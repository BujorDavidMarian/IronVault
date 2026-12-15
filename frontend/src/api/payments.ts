import { findOrder, updateOrder } from '../mocks/ordersDb';
import { describeShortages, findShortages } from '../mocks/inventory';
import {
    cancelCheckoutSession,
    confirmPayment,
    createCheckoutSession,
    retrieveCheckoutSession,
    type CardInput,
    type CheckoutSession,
    type PaymentResult,
} from '../mocks/stripeSandbox';

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';
const API_URL = import.meta.env.VITE_API_URL ?? '';

export type PaymentStart = { url: string };

// Opens a Stripe Checkout Session for an Unpaid order and returns where to send the customer.
// With the real backend this is Stripe's hosted page (https://checkout.stripe.com/…);
// in mock mode it is our own sandbox page at /pay/:sessionId.
export async function startPayment(orderId: string): Promise<PaymentStart> {
    if (!USE_MOCK) {
        const res = await fetch(`${API_URL}/api/payments/checkout-session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ orderId }),
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.message || 'Plata nu a putut fi inițiată.');
        }
        return res.json() as Promise<PaymentStart>;
    }

    const order = findOrder(orderId);
    if (!order) throw new Error('Comanda nu există.');
    if (order.status !== 'unpaid') throw new Error('Această comandă nu mai poate fi plătită.');

    // Fail early, before the customer types a card. The final check happens again,
    // under lock, when the payment is confirmed (see mocks/webhookServer.ts).
    const shortages = findShortages(order.items);
    if (shortages.length > 0) throw new Error(`Stoc insuficient: ${describeShortages(shortages)}`);

    const origin = window.location.origin;
    const session = createCheckoutSession({
        orderId: order.id,
        // The amount comes from the stored order (computed server-side), never from the cart in the browser.
        amountTotal: order.totalCents,
        lineItems: [
            ...order.items.map((i) => ({ name: i.name, quantity: i.quantity, amountCents: i.priceCents * i.quantity })),
            ...(order.shippingCents > 0 ? [{ name: 'Livrare', quantity: 1, amountCents: order.shippingCents }] : []),
        ],
        successUrl: `${origin}/order/${order.id}?payment=success`,
        cancelUrl: `${origin}/order/${order.id}?payment=cancelled`,
    });

    updateOrder(order.id, (o) => ({ ...o, payment: { provider: 'stripe', ...o.payment, sessionId: session.id } }));
    return { url: `/pay/${session.id}` };
}

// --- Mock-only: the sandbox payment page. With the real backend, Stripe hosts this page. ---

export async function getSandboxSession(sessionId: string): Promise<CheckoutSession | null> {
    return retrieveCheckoutSession(sessionId);
}

export async function paySandboxSession(sessionId: string, card: CardInput): Promise<PaymentResult> {
    return confirmPayment(sessionId, card);
}

export async function cancelSandboxSession(sessionId: string): Promise<string | null> {
    return cancelCheckoutSession(sessionId);
}

// Same-origin paths go through the router; Stripe's real page is a full navigation.
export function toPaymentPage(url: string, navigate: (to: string, options?: { replace?: boolean }) => void) {
    if (url.startsWith('/')) navigate(url, { replace: true });
    else window.location.assign(url);
}

// Stripe redirects to absolute URLs; inside the app we only need the path.
export function pathOf(url: string) {
    const parsed = new URL(url, window.location.origin);
    return parsed.origin === window.location.origin ? parsed.pathname + parsed.search : '/';
}
