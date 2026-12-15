import { updateOrder, findOrder } from './ordersDb';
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

function handleSessionCompleted(session: Record<string, unknown>): WebhookResponse {
    const orderId = orderIdOf(session);
    const order = orderId ? findOrder(orderId) : null;
    if (!order) return { status: 404, body: { error: 'Unknown order' } };

    // Async methods (bank transfers) complete the session before the money arrives.
    if (session.payment_status !== 'paid') return { status: 200, body: { received: true } };

    // Never trust the amount from the browser: it must match what the server computed.
    if (session.amount_total !== order.totalCents) {
        return { status: 400, body: { error: 'Amount mismatch' } };
    }

    if (order.status === 'unpaid') {
        updateOrder(order.id, (o) => ({
            ...o,
            status: 'paid',
            payment: {
                provider: 'stripe',
                sessionId: String(session.id),
                paymentIntentId: String(session.payment_intent),
                paidAt: new Date().toISOString(),
            },
        }));
    }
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
            response = handleSessionCompleted(event.data.object);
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
