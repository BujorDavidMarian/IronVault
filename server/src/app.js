import cors from 'cors';
import express from 'express';
// The catalog and shipping rules are shared with the frontend, so prices can't drift apart.
// (Node >= 22.18 runs these .ts files directly.)
import { mockProducts } from '../../frontend/src/mocks/data.ts';
import { shippingCostFor } from '../../frontend/src/lib/shipping.ts';
import { checkoutSessionBody, orderActionBody, orderId as orderIdSchema, validate } from './schemas.js';
import { csrfGuard, hashToken, newOrderToken, rateLimit, securityHeaders, tokenMatches } from './security.js';

// Builds the payments API. Everything it talks to is passed in, so tests can use a fake Stripe
// and an in-memory store.
export function createApp({ stripe, webhookSecret, clientUrl, store, catalog = mockProducts, log = console }) {
    const app = express();
    app.disable('x-powered-by');
    app.use(securityHeaders());
    app.use(cors({ origin: clientUrl, allowedHeaders: ['Content-Type', 'X-Order-Token'] }));

    // -----------------------------------------------------------------------
    // Webhook. Needs the raw body for the signature check, so it comes before express.json().
    // -----------------------------------------------------------------------
    app.post('/api/webhook/stripe', express.raw({ type: 'application/json', limit: '1mb' }), (req, res) => {
        let event;
        try {
            event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], webhookSecret);
        } catch (err) {
            log.warn('[webhook] rejected:', err.message);
            return res.status(400).json({ error: 'Webhook signature verification failed' });
        }

        if (store.alreadyProcessed(event.id)) return res.json({ received: true });

        const object = event.data.object;
        const orderId = object.metadata?.orderId;
        const record = orderId ? store.getPayment(orderId) : null;

        if (!record) {
            // Not one of ours (e.g. `stripe trigger` test events): acknowledge so Stripe stops retrying.
            store.markProcessed(event.id);
            return res.json({ received: true });
        }

        switch (event.type) {
            case 'checkout.session.completed':
            case 'checkout.session.async_payment_succeeded':
                if (object.payment_status === 'paid' && record.status !== 'paid' && record.status !== 'refunded') {
                    if (object.amount_total !== record.amountCents) {
                        log.warn(`[webhook] amount mismatch for ${orderId}`);
                        return res.status(400).json({ error: 'Amount mismatch' });
                    }
                    store.setPayment(orderId, {
                        status: 'paid',
                        sessionId: object.id,
                        paymentIntentId: object.payment_intent,
                        paidAt: new Date(event.created * 1000).toISOString(),
                        lastError: undefined,
                    });
                    log.log(`[webhook] ${orderId} paid (${object.payment_intent})`);
                }
                break;
            case 'checkout.session.expired':
                if (record.status === 'open' && record.sessionId === object.id) store.setPayment(orderId, { status: 'expired' });
                break;
            case 'payment_intent.payment_failed':
                if (record.status === 'open') {
                    store.setPayment(orderId, { lastError: object.last_payment_error?.message ?? 'Plata a eșuat.' });
                }
                break;
        }

        store.markProcessed(event.id);
        res.json({ received: true });
    });

    // Everything below is called by the browser: small JSON bodies only, CSRF-checked, rate-limited.
    app.use(express.json({ limit: '20kb' }));
    app.use('/api/payments', csrfGuard(clientUrl), rateLimit({ windowMs: 60_000, max: 60 }));

    // The order token proves the caller is the browser that started the order's payment.
    function ownedRecord(orderId, token, res) {
        const record = store.getPayment(orderId);
        if (!record || !tokenMatches(token, record.tokenHash)) {
            // Same answer for "doesn't exist" and "not yours": don't reveal which orders exist.
            res.status(404).json({ message: 'Comanda nu a fost găsită.' });
            return null;
        }
        return record;
    }

    // -----------------------------------------------------------------------
    // Checkout Session. The amount is recomputed here from the catalog: the browser only
    // says WHICH products and HOW MANY, never what they cost.
    // -----------------------------------------------------------------------
    app.post('/api/payments/checkout-session', validate(checkoutSessionBody), async (req, res) => {
        const { order, orderToken } = req.body;

        const lineItems = [];
        let subtotalCents = 0;
        for (const item of order.items) {
            const product = catalog.find((p) => p.id === item.productId);
            if (!product) return res.status(400).json({ message: 'Produs inexistent.', field: 'order.items' });
            subtotalCents += product.priceCents * item.quantity;
            lineItems.push({
                quantity: item.quantity,
                price_data: { currency: 'ron', unit_amount: product.priceCents, product_data: { name: product.name } },
            });
        }
        const shippingCents = shippingCostFor(order.shippingMethod, subtotalCents);
        if (shippingCents > 0) {
            lineItems.push({
                quantity: 1,
                price_data: {
                    currency: 'ron',
                    unit_amount: shippingCents,
                    product_data: { name: order.shippingMethod === 'express' ? 'Livrare – curier express' : 'Livrare – curier standard' },
                },
            });
        }

        const existing = store.getPayment(order.id);
        // An order that already started a payment can only be continued by whoever holds its token.
        if (existing && !tokenMatches(orderToken, existing.tokenHash)) {
            return res.status(404).json({ message: 'Comanda nu a fost găsită.' });
        }
        if (existing?.status === 'paid' || existing?.status === 'refunded') {
            return res.status(409).json({ message: 'Această comandă a fost deja plătită.' });
        }
        // Only one open payment page per order: close the previous one before opening a new one.
        if (existing?.status === 'open' && existing.sessionId) {
            await stripe.checkout.sessions.expire(existing.sessionId).catch(() => undefined);
        }

        const token = existing ? orderToken : newOrderToken();
        try {
            const session = await stripe.checkout.sessions.create({
                mode: 'payment',
                line_items: lineItems,
                customer_email: order.customerEmail,
                metadata: { orderId: order.id },
                payment_intent_data: { metadata: { orderId: order.id } },
                success_url: `${clientUrl}/order/${order.id}?payment=success`,
                cancel_url: `${clientUrl}/order/${order.id}?payment=cancelled`,
                expires_at: Math.floor(Date.now() / 1000) + 30 * 60, // Stripe's minimum: 30 minutes
            });
            store.setPayment(order.id, {
                status: 'open',
                sessionId: session.id,
                amountCents: session.amount_total,
                tokenHash: hashToken(token),
                lastError: undefined,
            });
            res.json({ url: session.url, sessionId: session.id, amountTotal: session.amount_total, orderToken: token });
        } catch (err) {
            log.error('[checkout-session]', err.message);
            res.status(502).json({ message: 'Stripe nu a putut crea sesiunea de plată.' });
        }
    });

    // What the webhook recorded for an order. The browser uses it to update its local copy.
    app.get('/api/payments/status/:orderId', (req, res) => {
        if (!orderIdSchema.safeParse(req.params.orderId).success) return res.status(400).json({ message: 'Comandă invalidă.' });
        const record = ownedRecord(req.params.orderId, req.get('x-order-token'), res);
        if (!record) return;
        const { status, sessionId, paymentIntentId, paidAt, lastError, refundId, refundedAt, amountCents } = record;
        res.json({ status, sessionId, paymentIntentId, paidAt, lastError, refundId, refundedAt, amountCents });
    });

    // Refund a paid order (cancel, or the stock ran out before the payment was confirmed). Idempotent.
    app.post('/api/payments/refund', validate(orderActionBody), async (req, res) => {
        const record = ownedRecord(req.body.orderId, req.body.orderToken, res);
        if (!record) return;
        if (record.status === 'refunded') return res.json({ refundId: record.refundId, refundedAt: record.refundedAt });
        if (record.status !== 'paid' || !record.paymentIntentId) {
            return res.status(409).json({ message: 'Comanda nu are o plată de rambursat.' });
        }
        try {
            const refund = await stripe.refunds.create({ payment_intent: record.paymentIntentId }, { idempotencyKey: `refund-${record.orderId}` });
            const saved = store.setPayment(record.orderId, { status: 'refunded', refundId: refund.id, refundedAt: new Date().toISOString() });
            log.log(`[refund] ${record.orderId} → ${refund.id}`);
            res.json({ refundId: saved.refundId, refundedAt: saved.refundedAt });
        } catch (err) {
            log.error('[refund]', err.message);
            res.status(502).json({ message: 'Rambursarea a eșuat.' });
        }
    });

    // Close the payment page of an unpaid order that is being cancelled.
    app.post('/api/payments/expire', validate(orderActionBody), async (req, res) => {
        const record = ownedRecord(req.body.orderId, req.body.orderToken, res);
        if (!record) return;
        if (record.status === 'open' && record.sessionId) {
            await stripe.checkout.sessions.expire(record.sessionId).catch(() => undefined);
            store.setPayment(record.orderId, { status: 'expired' });
        }
        res.json({ ok: true });
    });

    app.use((req, res) => res.status(404).json({ message: 'Not found' }));
    // Malformed JSON and other errors: a short message, never a stack trace.
    app.use((err, req, res, _next) => {
        const status = err.status ?? err.statusCode ?? 500;
        if (status >= 500) log.error('[error]', err);
        res.status(status).json({ message: status >= 500 ? 'Eroare internă.' : 'Cerere invalidă.' });
    });

    return app;
}
