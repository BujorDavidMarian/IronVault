import type { Order } from '../types';
import { findOrder, updateOrder } from '../mocks/ordersDb';
import { applyPaidSession } from '../mocks/webhookServer';
import { getSessionUser } from '../mocks/session';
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

// Real Stripe test mode while the rest of the store still runs on mock data:
// the payments server (server/) creates the Checkout Session, receives Stripe's webhook
// and issues refunds; the browser then applies the confirmed payment to its local order.
export const REAL_STRIPE = import.meta.env.VITE_USE_REAL_STRIPE === 'true';
const PAYMENTS_API = API_URL || 'http://localhost:5000';
export const REFUND_PENDING = 'pending';

// The secret the server handed out for this order (A10): proves this browser started its payment.
function orderTokenOf(orderId: string) {
    return findOrder(orderId)?.payment?.orderToken;
}

async function paymentsApi<T>(path: string, body?: unknown, orderToken?: string): Promise<T> {
    let res: Response;
    try {
        res = await fetch(`${PAYMENTS_API}${path}`, body === undefined
            ? { headers: orderToken ? { 'X-Order-Token': orderToken } : undefined }
            : {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
    } catch {
        throw new Error('Serverul de plăți nu răspunde. Pornește-l cu `npm run server`.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Eroare la serverul de plăți.');
    return data as T;
}

type ServerPayment = {
    status: 'none' | 'open' | 'paid' | 'expired' | 'refunded';
    sessionId?: string;
    paymentIntentId?: string;
    paidAt?: string;
    lastError?: string;
    amountCents?: number;
};

// Brings the local order up to date with what Stripe's webhook told the server.
export async function syncStripePayment(orderId: string): Promise<void> {
    if (!REAL_STRIPE) return;
    const order = findOrder(orderId);
    if (!order || !order.payment?.sessionId) return;

    const settled = order.status !== 'unpaid' && order.payment.refundId !== REFUND_PENDING;
    if (settled && order.status !== 'cancelled') return;

    const server = await paymentsApi<ServerPayment>(
        `/api/payments/status/${encodeURIComponent(orderId)}`,
        undefined,
        order.payment.orderToken,
    ).catch(() => null);
    if (!server) return;

    const confirmed = server.status === 'paid' || server.status === 'refunded';
    const newPayment = server.paymentIntentId !== order.payment.paymentIntentId;
    if (confirmed && (order.status === 'unpaid' || (order.status === 'cancelled' && newPayment))) {
        await applyPaidSession(
            orderId,
            {
                id: server.sessionId,
                payment_intent: server.paymentIntentId,
                amount_total: server.amountCents,
                payment_status: 'paid',
                paid_at: server.paidAt,
            },
            () => REFUND_PENDING,
        );
    } else if (!confirmed && server.lastError && order.status === 'unpaid' && order.payment.lastError !== server.lastError) {
        updateOrder(orderId, (o) => ({ ...o, payment: { provider: 'stripe', ...o.payment, lastError: server.lastError } }));
    }

    // Paid, but the stock had run out (or the order was cancelled meanwhile): refund it for real.
    if (findOrder(orderId)?.payment?.refundId === REFUND_PENDING) {
        const refund = await refundStripePayment(orderId).catch(() => null);
        if (refund) updateOrder(orderId, (o) => ({ ...o, payment: { provider: 'stripe', ...o.payment, ...refund } }));
    }
}

export async function refundStripePayment(orderId: string) {
    return paymentsApi<{ refundId: string; refundedAt: string }>('/api/payments/refund', { orderId, orderToken: orderTokenOf(orderId) });
}

export async function expireStripeSession(orderId: string) {
    await paymentsApi('/api/payments/expire', { orderId, orderToken: orderTokenOf(orderId) }).catch(() => undefined);
}

// Prefills the email on Stripe's page with the logged-in customer's address.
function currentUserEmail(): string | undefined {
    try {
        return JSON.parse(localStorage.getItem('ironvault_auth_v1') ?? 'null')?.user?.email;
    } catch {
        return undefined;
    }
}

async function startRealStripePayment(order: Order): Promise<PaymentStart> {
    const session = await paymentsApi<{ url: string; sessionId: string; amountTotal: number; orderToken: string }>('/api/payments/checkout-session', {
        orderToken: order.payment?.orderToken,
        // Only what and how many: the server looks up the prices itself.
        order: {
            id: order.id,
            items: order.items.map(({ productId, quantity }) => ({ productId, quantity })),
            shippingMethod: order.shippingMethod,
            customerEmail: currentUserEmail(),
        },
    });
    if (session.amountTotal !== order.totalCents) {
        throw new Error('Prețurile s-au schimbat între timp. Plasează din nou comanda.');
    }
    updateOrder(order.id, (o) => ({
        ...o,
        payment: { provider: 'stripe', ...o.payment, sessionId: session.sessionId, orderToken: session.orderToken },
    }));
    return { url: session.url };
}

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
    // A10: only the customer who placed the order can pay for it.
    if (!order || order.userId !== getSessionUser()?.id) throw new Error('Comanda nu există.');
    if (order.status !== 'unpaid') throw new Error('Această comandă nu mai poate fi plătită.');

    // Fail early, before the customer types a card. The final check happens again,
    // under lock, when the payment is confirmed (see mocks/webhookServer.ts).
    const shortages = findShortages(order.items);
    if (shortages.length > 0) throw new Error(`Stoc insuficient: ${describeShortages(shortages)}`);

    if (REAL_STRIPE) return startRealStripePayment(order);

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
