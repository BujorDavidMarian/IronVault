import { updateOrder, findOrder, refundId } from './ordersDb';
import { decrementStock, describeShortages, withStockLock } from './inventory';
import { MOCK_WEBHOOK_SECRET, verifySignature } from './stripeSignature';

// The backend's POST /api/webhook/stripe, run in the browser while there is no backend.
// Only this handler may mark an order Paid: the success redirect from Stripe proves nothing,
// because anyone can open /order/…?payment=success by hand.

const PROCESSED_EVENTS_KEY = 'ironvault_stripe_processed_events_v1';

export type StripeEvent = {
    id: string;           // evt_…
    type: string;         // "checkout.session.completed", …
    created: number;
    data: { object: Record<string, unknown> };
};

export type WebhookResponse = { status: number; body: { received?: boolean; error?: string } };

function readProcessed(): string[] {
    try {
        const parsed = JSON.parse(localStorage.getItem(PROCESSED_EVENTS_KEY) ?? '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function markProcessed(eventId: string) {
    // Keep the last 200 ids: enough to catch Stripe's retries of the same event.
    const ids = [eventId, ...readProcessed()].slice(0, 200);
    localStorage.setItem(PROCESSED_EVENTS_KEY, JSON.stringify(ids));
}

function orderIdOf(object: Record<string, unknown>): string | undefined {
    const metadata = object.metadata as Record<string, string> | undefined;
    return metadata?.orderId;
}

// A7: the payment and the stock decrement happen together, under the stock lock.
// Order of events inside the lock: re-read the order, check + take stock, then mark Paid.
// If the last unit was sold to someone else in the meantime, the money goes back instead.
async function handleSessionCompleted(session: Record<string, unknown>): Promise<WebhookResponse> {
    const orderId = orderIdOf(session);
    if (!orderId || !findOrder(orderId)) return { status: 404, body: { error: 'Unknown order' } };
    return applyPaidSession(orderId, session);
}

// Also used with real Stripe (api/payments.ts): once the server's webhook has confirmed a payment,
// the browser applies it to its local order + stock with exactly the same rules.
// `makeRefundId` lets real mode mark a refund as pending until Stripe has issued it.
export function applyPaidSession(orderId: string, session: Record<string, unknown>, makeRefundId: () => string = refundId) {
    return withStockLock(() => completeOrderPayment(orderId, session, makeRefundId));
}

function completeOrderPayment(orderId: string, session: Record<string, unknown>, makeRefundId: () => string): WebhookResponse {
    // Read again now that we hold the lock: another tab may have changed it while we waited.
    const order = findOrder(orderId);
    if (!order) return { status: 404, body: { error: 'Unknown order' } };

    // Async methods (bank transfers) complete the session before the money arrives.
    if (session.payment_status !== 'paid') return { status: 200, body: { received: true } };

    // Never trust the amount from the browser: it must match what the server computed.
    if (session.amount_total !== order.totalCents) {
        return { status: 400, body: { error: 'Amount mismatch' } };
    }

    const now = new Date().toISOString();
    const payment = {
        provider: 'stripe' as const,
        sessionId: String(session.id),
        paymentIntentId: String(session.payment_intent),
        paidAt: typeof session.paid_at === 'string' ? session.paid_at : now,
    };

    if (order.status === 'cancelled' && order.payment?.paymentIntentId !== payment.paymentIntentId) {
        // Paid from a tab left open after the order was cancelled: refund, take no stock.
        updateOrder(order.id, (o) => ({ ...o, payment: { ...payment, refundId: makeRefundId(), refundedAt: now } }));
        return { status: 200, body: { received: true } };
    }
    if (order.status !== 'unpaid') return { status: 200, body: { received: true } };

    const taken = decrementStock(order.items);
    if (!taken.ok) {
        updateOrder(order.id, (o) => ({
            ...o,
            status: 'cancelled',
            cancelledAt: now,
            cancelReason: `Stoc epuizat înainte de confirmarea plății (${describeShortages(taken.shortages)}). Suma a fost rambursată integral.`,
            payment: { ...payment, refundId: makeRefundId(), refundedAt: now },
        }));
        return { status: 200, body: { received: true } };
    }

    updateOrder(order.id, (o) => ({ ...o, status: 'paid', stockDeducted: true, payment }));
    return { status: 200, body: { received: true } };
}

function handlePaymentFailed(intent: Record<string, unknown>): WebhookResponse {
    const orderId = orderIdOf(intent);
    if (!orderId || !findOrder(orderId)) return { status: 404, body: { error: 'Unknown order' } };

    const lastError = (intent.last_payment_error as { message?: string } | undefined)?.message ?? 'Plata a eșuat.';
    // The order stays Unpaid; the customer can try again from the order page.
    updateOrder(orderId, (o) => (o.status === 'unpaid' ? { ...o, payment: { provider: 'stripe', ...o.payment, lastError } } : o));
    return { status: 200, body: { received: true } };
}

export async function handleStripeWebhook(rawBody: string, signatureHeader: string | null): Promise<WebhookResponse> {
    const check = await verifySignature(rawBody, signatureHeader, MOCK_WEBHOOK_SECRET);
    if (!check.valid) return { status: 400, body: { error: `Webhook signature verification failed: ${check.reason}` } };

    let event: StripeEvent;
    try {
        event = JSON.parse(rawBody);
    } catch {
        return { status: 400, body: { error: 'Invalid JSON' } };
    }

    // Stripe delivers "at least once": the same event can arrive twice. Handle it only once.
    if (readProcessed().includes(event.id)) return { status: 200, body: { received: true } };

    let response: WebhookResponse;
    switch (event.type) {
        case 'checkout.session.completed':
        case 'checkout.session.async_payment_succeeded':
            response = await handleSessionCompleted(event.data.object);
            break;
        case 'payment_intent.payment_failed':
            response = handlePaymentFailed(event.data.object);
            break;
        default:
            // Events we don't use are acknowledged, otherwise Stripe keeps retrying them.
            response = { status: 200, body: { received: true } };
    }

    if (response.status === 200) markProcessed(event.id);
    return response;
}
