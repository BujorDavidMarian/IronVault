import Stripe from 'stripe';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createMemoryStore } from '../src/store.js';

// A12: integration tests of the payments server, with a fake Stripe (no network)
// but Stripe's real webhook signing, so signatures are checked exactly like in production.

const WEBHOOK_SECRET = 'whsec_test_secret';
const CLIENT = 'http://localhost:5173';
const realStripe = new Stripe('sk_test_fake_key_for_signing_only');

function fakeStripe() {
    return {
        webhooks: realStripe.webhooks,
        checkout: {
            sessions: {
                create: vi.fn(async (params) => ({
                    id: 'cs_test_123',
                    url: 'https://checkout.stripe.com/c/pay/cs_test_123',
                    amount_total: params.line_items.reduce((sum, l) => sum + l.price_data.unit_amount * l.quantity, 0),
                })),
                expire: vi.fn(async () => ({})),
            },
        },
        refunds: { create: vi.fn(async () => ({ id: 're_test_1' })) },
    };
}

const silent = { log() {}, warn() {}, error() {} };
let stripe, app;

beforeEach(() => {
    stripe = fakeStripe();
    app = createApp({ stripe, webhookSecret: WEBHOOK_SECRET, clientUrl: CLIENT, store: createMemoryStore(), log: silent });
});

const order = (items = [{ productId: 1, quantity: 2 }]) => ({ order: { id: 'IV-TEST1', items, shippingMethod: 'standard' } });

function startCheckout(body = order()) {
    return request(app).post('/api/payments/checkout-session').set('Origin', CLIENT).send(body);
}

function sendWebhook(event, secret = WEBHOOK_SECRET) {
    const payload = JSON.stringify(event);
    const header = realStripe.webhooks.generateTestHeaderString({ payload, secret });
    return request(app).post('/api/webhook/stripe').set('Content-Type', 'application/json').set('Stripe-Signature', header).send(payload);
}

const paidEvent = (amount, id = 'evt_1') => ({
    id,
    type: 'checkout.session.completed',
    created: Math.floor(Date.now() / 1000),
    data: { object: { id: 'cs_test_123', payment_intent: 'pi_test_1', payment_status: 'paid', amount_total: amount, metadata: { orderId: 'IV-TEST1' } } },
});

describe('payments server', () => {
    it('computes the amount from the catalog, not from the request', async () => {
        const res = await startCheckout();
        expect(res.status).toBe(200);
        // 2 × Hex Dumbbell 10 kg (189,00) + standard shipping (19,99)
        expect(res.body.amountTotal).toBe(2 * 18900 + 1999);
        expect(res.body.orderToken).toEqual(expect.any(String));
        const lines = stripe.checkout.sessions.create.mock.calls[0][0].line_items;
        expect(lines[0].price_data.unit_amount).toBe(18900);
    });

    it('rejects unknown products, bad quantities and unexpected fields', async () => {
        expect((await startCheckout(order([{ productId: 9999, quantity: 1 }]))).status).toBe(400);
        expect((await startCheckout(order([{ productId: 1, quantity: 0 }]))).status).toBe(400);
        expect((await startCheckout(order([{ productId: 1, quantity: 1, priceCents: 1 }]))).status).toBe(400);
        expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
    });

    it('blocks cross-site requests (CSRF)', async () => {
        const noOrigin = await request(app).post('/api/payments/checkout-session').send(order());
        const evil = await request(app).post('/api/payments/checkout-session').set('Origin', 'https://evil.example').send(order());
        const form = await request(app).post('/api/payments/refund').set('Origin', CLIENT).type('form').send('orderId=IV-TEST1');
        expect([noOrigin.status, evil.status, form.status]).toEqual([403, 403, 415]);
    });

    it('rejects webhooks with a wrong signature', async () => {
        await startCheckout();
        const res = await sendWebhook(paidEvent(39799), 'whsec_attacker');
        expect(res.status).toBe(400);
    });

    it('marks the order paid on a valid webhook, visible only with the order token', async () => {
        const { body } = await startCheckout();
        expect((await sendWebhook(paidEvent(body.amountTotal))).status).toBe(200);

        const withToken = await request(app).get('/api/payments/status/IV-TEST1').set('X-Order-Token', body.orderToken);
        expect(withToken.body).toMatchObject({ status: 'paid', paymentIntentId: 'pi_test_1' });
        const without = await request(app).get('/api/payments/status/IV-TEST1');
        expect(without.status).toBe(404);
    });

    it('ignores a payment with the wrong amount', async () => {
        const { body } = await startCheckout();
        expect((await sendWebhook(paidEvent(100))).status).toBe(400);
        const status = await request(app).get('/api/payments/status/IV-TEST1').set('X-Order-Token', body.orderToken);
        expect(status.body.status).toBe('open');
    });

    it('refunds only for the token holder, and only once', async () => {
        const { body } = await startCheckout();
        await sendWebhook(paidEvent(body.amountTotal));
        const refund = (token) => request(app).post('/api/payments/refund').set('Origin', CLIENT).send({ orderId: 'IV-TEST1', orderToken: token });

        expect((await refund('x'.repeat(32))).status).toBe(404);
        expect((await refund(body.orderToken)).body.refundId).toBe('re_test_1');
        expect((await refund(body.orderToken)).body.refundId).toBe('re_test_1');
        expect(stripe.refunds.create).toHaveBeenCalledTimes(1);
    });

    it('sends security headers and hides the framework', async () => {
        const res = await request(app).get('/api/payments/status/IV-TEST1');
        expect(res.headers['x-content-type-options']).toBe('nosniff');
        expect(res.headers['x-powered-by']).toBeUndefined();
    });
});
