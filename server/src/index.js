import cors from 'cors';
import express from 'express';
import Stripe from 'stripe';
// The catalog and shipping rules are shared with the frontend, so prices can't drift apart.
// (Node >= 22.18 runs these .ts files directly.)
import { mockProducts } from '../../frontend/src/mocks/data.ts';
import { shippingCostFor } from '../../frontend/src/lib/shipping.ts';
import { alreadyProcessed, getPayment, markProcessed, setPayment } from './paymentsStore.js';

const { PORT = '5000', CLIENT_URL = 'http://localhost:5173', STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET } = process.env;

if (!STRIPE_SECRET_KEY?.startsWith('sk_test_') && !STRIPE_SECRET_KEY?.startsWith('rk_test_')) {
    console.error('STRIPE_SECRET_KEY must be a TEST key (sk_test_…) in the .env at the repo root.');
    process.exit(1);
}
if (!STRIPE_WEBHOOK_SECRET?.startsWith('whsec_')) {
    console.error('STRIPE_WEBHOOK_SECRET is missing: copy the whsec_… printed by `stripe listen` into .env.');
    process.exit(1);
}

const stripe = new Stripe(STRIPE_SECRET_KEY);
const app = express();
app.use(cors({ origin: CLIENT_URL }));

// ---------------------------------------------------------------------------
// Webhook. Needs the raw body for the signature check, so it comes before express.json().
// ---------------------------------------------------------------------------
app.post('/api/webhook/stripe', express.raw({ type: 'application/json' }), (req, res) => {
    let event;
    try {
        event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], STRIPE_WEBHOOK_SECRET);
    } catch (err) {
        console.warn('[webhook] rejected:', err.message);
        return res.status(400).json({ error: `Webhook signature verification failed: ${err.message}` });
    }

    if (alreadyProcessed(event.id)) return res.json({ received: true });

    const object = event.data.object;
    const orderId = object.metadata?.orderId;
    const record = orderId ? getPayment(orderId) : null;

    if (!record) {
        // Not one of ours (e.g. `stripe trigger` test events): acknowledge so Stripe stops retrying.
        markProcessed(event.id);
        return res.json({ received: true });
    }

    switch (event.type) {
        case 'checkout.session.completed':
        case 'checkout.session.async_payment_succeeded':
            if (object.payment_status === 'paid' && record.status !== 'paid' && record.status !== 'refunded') {
                if (object.amount_total !== record.amountCents) {
                    console.warn(`[webhook] amount mismatch for ${orderId}`);
                    return res.status(400).json({ error: 'Amount mismatch' });
                }
                setPayment(orderId, {
                    status: 'paid',
                    sessionId: object.id,
                    paymentIntentId: object.payment_intent,
                    paidAt: new Date(event.created * 1000).toISOString(),
                    lastError: undefined,
                });
                console.log(`[webhook] ${orderId} paid (${object.payment_intent})`);
            }
            break;
        case 'checkout.session.expired':
            if (record.status === 'open' && record.sessionId === object.id) setPayment(orderId, { status: 'expired' });
            break;
        case 'payment_intent.payment_failed':
            if (record.status === 'open') {
                setPayment(orderId, { lastError: object.last_payment_error?.message ?? 'Plata a eșuat.' });
                console.log(`[webhook] ${orderId} payment failed: ${object.last_payment_error?.code}`);
            }
            break;
    }

    markProcessed(event.id);
    res.json({ received: true });
});

app.use(express.json({ limit: '50kb' }));

// ---------------------------------------------------------------------------
// Checkout Session. The amount is recomputed here from the catalog: the browser only
// says WHICH products and HOW MANY, never what they cost.
// ---------------------------------------------------------------------------
app.post('/api/payments/checkout-session', async (req, res) => {
    const order = req.body?.order;
    if (!order || typeof order.id !== 'string' || !/^IV-[A-Z0-9]{1,12}$/.test(order.id)) {
        return res.status(400).json({ message: 'Comandă invalidă.' });
    }
    if (!Array.isArray(order.items) || order.items.length === 0 || order.items.length > 50) {
        return res.status(400).json({ message: 'Comanda nu are produse.' });
    }
    if (!['standard', 'express'].includes(order.shippingMethod)) {
        return res.status(400).json({ message: 'Metodă de livrare invalidă.' });
    }

    const lineItems = [];
    let subtotalCents = 0;
    for (const item of order.items) {
        const product = mockProducts.find((p) => p.id === item.productId);
        const quantity = Number(item.quantity);
        if (!product || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
            return res.status(400).json({ message: 'Produs sau cantitate invalidă.' });
        }
        subtotalCents += product.priceCents * quantity;
        lineItems.push({
            quantity,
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

    const existing = getPayment(order.id);
    if (existing?.status === 'paid' || existing?.status === 'refunded') {
        return res.status(409).json({ message: 'Această comandă a fost deja plătită.' });
    }
    // Only one open payment page per order: close the previous one before opening a new one.
    if (existing?.status === 'open' && existing.sessionId) {
        await stripe.checkout.sessions.expire(existing.sessionId).catch(() => undefined);
    }

    try {
        const session = await stripe.checkout.sessions.create({
            mode: 'payment',
            line_items: lineItems,
            customer_email: typeof order.customerEmail === 'string' ? order.customerEmail : undefined,
            metadata: { orderId: order.id },
            payment_intent_data: { metadata: { orderId: order.id } },
            success_url: `${CLIENT_URL}/order/${order.id}?payment=success`,
            cancel_url: `${CLIENT_URL}/order/${order.id}?payment=cancelled`,
            expires_at: Math.floor(Date.now() / 1000) + 30 * 60, // Stripe's minimum: 30 minutes
        });
        setPayment(order.id, { status: 'open', sessionId: session.id, amountCents: session.amount_total, lastError: undefined });
        res.json({ url: session.url, sessionId: session.id, amountTotal: session.amount_total });
    } catch (err) {
        console.error('[checkout-session]', err.message);
        res.status(502).json({ message: 'Stripe nu a putut crea sesiunea de plată.' });
    }
});

// What the webhook recorded for an order. The browser uses it to update its local copy.
app.get('/api/payments/status/:orderId', (req, res) => {
    const record = getPayment(req.params.orderId);
    if (!record) return res.json({ status: 'none' });
    const { status, sessionId, paymentIntentId, paidAt, lastError, refundId, refundedAt, amountCents } = record;
    res.json({ status, sessionId, paymentIntentId, paidAt, lastError, refundId, refundedAt, amountCents });
});

// Refund a paid order (cancel, or the stock ran out before the payment was confirmed). Idempotent.
app.post('/api/payments/refund', async (req, res) => {
    const record = getPayment(String(req.body?.orderId ?? ''));
    if (record?.status === 'refunded') return res.json({ refundId: record.refundId, refundedAt: record.refundedAt });
    if (record?.status !== 'paid' || !record.paymentIntentId) {
        return res.status(409).json({ message: 'Comanda nu are o plată de rambursat.' });
    }
    try {
        const refund = await stripe.refunds.create({ payment_intent: record.paymentIntentId }, { idempotencyKey: `refund-${record.orderId}` });
        const saved = setPayment(record.orderId, { status: 'refunded', refundId: refund.id, refundedAt: new Date().toISOString() });
        console.log(`[refund] ${record.orderId} → ${refund.id}`);
        res.json({ refundId: saved.refundId, refundedAt: saved.refundedAt });
    } catch (err) {
        console.error('[refund]', err.message);
        res.status(502).json({ message: 'Rambursarea a eșuat.' });
    }
});

// Close the payment page of an unpaid order that is being cancelled.
app.post('/api/payments/expire', async (req, res) => {
    const record = getPayment(String(req.body?.orderId ?? ''));
    if (record?.status === 'open' && record.sessionId) {
        await stripe.checkout.sessions.expire(record.sessionId).catch(() => undefined);
        setPayment(record.orderId, { status: 'expired' });
    }
    res.json({ ok: true });
});

app.listen(Number(PORT), () => {
    console.log(`IronVault payments server on http://localhost:${PORT} (Stripe test mode)`);
    console.log(`Webhooks: stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.expired,payment_intent.payment_failed --forward-to localhost:${PORT}/api/webhook/stripe`);
});
