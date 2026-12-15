import { MOCK_WEBHOOK_SECRET, signPayload } from './stripeSignature';
import { handleStripeWebhook, type StripeEvent } from './webhookServer';

// A small stand-in for Stripe in test mode: Checkout Sessions, the official test cards,
// and webhook delivery (signed, like Stripe does) to our webhook handler.

const SESSIONS_KEY = 'ironvault_stripe_sessions_v1';
const SESSION_LIFETIME_MS = 30 * 60 * 1000; // Stripe allows 30 min – 24 h; we use the minimum.

export type CheckoutSession = {
    id: string;                 // cs_test_…
    orderId: string;
    amountTotal: number;        // in bani, like Stripe's smallest currency unit
    currency: 'ron';
    customerEmail?: string;
    lineItems: { name: string; quantity: number; amountCents: number }[];
    status: 'open' | 'complete' | 'expired';
    paymentStatus: 'unpaid' | 'paid';
    successUrl: string;
    cancelUrl: string;
    expiresAt: number;
};

export type CardInput = { number: string; expiry: string; cvc: string; name: string };
export type PaymentResult = { ok: true; redirectTo: string } | { ok: false; message: string };

// The test cards from https://docs.stripe.com/testing that the demo uses.
export const TEST_CARDS = [
    { number: '4242 4242 4242 4242', label: 'Plată reușită' },
    { number: '4000 0000 0000 0002', label: 'Card refuzat' },
    { number: '4000 0000 0000 9995', label: 'Fonduri insuficiente' },
] as const;

const DECLINES: Record<string, { code: string; message: string }> = {
    '4000000000000002': { code: 'card_declined', message: 'Cardul a fost refuzat.' },
    '4000000000009995': { code: 'insufficient_funds', message: 'Fonduri insuficiente pe card.' },
    '4000000000000069': { code: 'expired_card', message: 'Cardul a expirat.' },
    '4000000000000127': { code: 'incorrect_cvc', message: 'Codul CVC este incorect.' },
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function randomId(prefix: string) {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    return prefix + Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 24);
}

function readSessions(): CheckoutSession[] {
    try {
        const parsed = JSON.parse(localStorage.getItem(SESSIONS_KEY) ?? '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function writeSessions(sessions: CheckoutSession[]) {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions.slice(0, 50)));
}

function saveSession(session: CheckoutSession) {
    writeSessions([session, ...readSessions().filter((s) => s.id !== session.id)]);
}

export function createCheckoutSession(input: Omit<CheckoutSession, 'id' | 'status' | 'paymentStatus' | 'expiresAt' | 'currency'>) {
    const session: CheckoutSession = {
        ...input,
        id: randomId('cs_test_'),
        currency: 'ron',
        status: 'open',
        paymentStatus: 'unpaid',
        expiresAt: Date.now() + SESSION_LIFETIME_MS,
    };
    saveSession(session);
    return session;
}

export function retrieveCheckoutSession(id: string): CheckoutSession | null {
    const session = readSessions().find((s) => s.id === id) ?? null;
    if (session?.status === 'open' && Date.now() > session.expiresAt) {
        const expired = { ...session, status: 'expired' as const };
        saveSession(expired);
        return expired;
    }
    return session;
}

// Sends an event to our webhook the way Stripe (or `stripe listen`) would: raw JSON body + signature header.
async function deliverEvent(type: string, object: Record<string, unknown>) {
    const event: StripeEvent = { id: randomId('evt_'), type, created: Math.floor(Date.now() / 1000), data: { object } };
    const rawBody = JSON.stringify(event);
    const signature = await signPayload(rawBody, MOCK_WEBHOOK_SECRET);
    const response = await handleStripeWebhook(rawBody, signature);
    if (response.status !== 200) console.warn('[stripe mock] webhook answered', response.status, response.body);
    return response;
}

function luhnValid(digits: string) {
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
        let d = Number(digits[digits.length - 1 - i]);
        if (i % 2 === 1) {
            d *= 2;
            if (d > 9) d -= 9;
        }
        sum += d;
    }
    return sum % 10 === 0;
}

function validateCard(card: CardInput): string | null {
    const digits = card.number.replace(/\s+/g, '');
    if (!/^\d{16}$/.test(digits) || !luhnValid(digits)) return 'Numărul cardului este invalid.';

    const match = card.expiry.replace(/\s+/g, '').match(/^(\d{2})\/(\d{2})$/);
    if (!match) return 'Data expirării trebuie să fie în formatul LL/AA.';
    const month = Number(match[1]);
    const year = 2000 + Number(match[2]);
    const now = new Date();
    if (month < 1 || month > 12) return 'Luna expirării este invalidă.';
    if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) {
        return 'Cardul a expirat.';
    }

    if (!/^\d{3,4}$/.test(card.cvc.trim())) return 'Codul CVC este invalid.';
    if (!card.name.trim()) return 'Introdu numele de pe card.';
    return null;
}

export async function confirmPayment(sessionId: string, card: CardInput): Promise<PaymentResult> {
    await wait(900); // the card network takes a moment

    const session = retrieveCheckoutSession(sessionId);
    if (!session) return { ok: false, message: 'Sesiunea de plată nu există.' };
    if (session.status === 'expired') return { ok: false, message: 'Sesiunea de plată a expirat. Reia plata din pagina comenzii.' };
    if (session.status === 'complete') return { ok: true, redirectTo: session.successUrl };

    const invalid = validateCard(card);
    if (invalid) return { ok: false, message: invalid };

    const digits = card.number.replace(/\s+/g, '');
    const paymentIntentId = randomId('pi_');
    const metadata = { orderId: session.orderId };

    const decline = DECLINES[digits] ?? (digits === '4242424242424242'
        ? null
        // Like Stripe in test mode: real card numbers are refused.
        : { code: 'card_declined', message: 'Ești în modul de test: folosește unul din cardurile de test.' });

    if (decline) {
        await deliverEvent('payment_intent.payment_failed', {
            id: paymentIntentId,
            object: 'payment_intent',
            amount: session.amountTotal,
            currency: session.currency,
            metadata,
            last_payment_error: { code: decline.code, message: decline.message },
        });
        return { ok: false, message: decline.message };
    }

    const completed = { ...session, status: 'complete' as const, paymentStatus: 'paid' as const };
    saveSession(completed);

    await deliverEvent('checkout.session.completed', {
        id: session.id,
        object: 'checkout.session',
        amount_total: session.amountTotal,
        currency: session.currency,
        customer_email: session.customerEmail,
        metadata,
        mode: 'payment',
        payment_intent: paymentIntentId,
        payment_status: 'paid',
        status: 'complete',
    });

    return { ok: true, redirectTo: session.successUrl };
}

// What the backend calls (stripe.checkout.sessions.expire) when an unpaid order is cancelled,
// so the customer can no longer pay for it from a tab left open.
export function expireCheckoutSession(sessionId: string) {
    const session = retrieveCheckoutSession(sessionId);
    if (session?.status === 'open') saveSession({ ...session, status: 'expired' });
}

export function cancelCheckoutSession(sessionId: string): string | null {
    const session = retrieveCheckoutSession(sessionId);
    if (!session) return null;
    if (session.status === 'open') saveSession({ ...session, status: 'expired' });
    void deliverEvent('checkout.session.expired', { id: session.id, object: 'checkout.session', metadata: { orderId: session.orderId } });
    return session.cancelUrl;
}
