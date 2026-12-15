import { describe, expect, it } from 'vitest';
import { currentStock } from '../mocks/inventory';
import { findOrder } from '../mocks/ordersDb';
import { MOCK_WEBHOOK_SECRET, signPayload, verifySignature } from '../mocks/stripeSignature';
import { handleStripeWebhook } from '../mocks/webhookServer';
import { DECLINED_CARD, HEX_10KG, line, loginAsAthlete, pay, placeOrder } from './helpers';

function completedEvent(orderId: string, amount: number, eventId = 'evt_test_1') {
    return JSON.stringify({
        id: eventId,
        type: 'checkout.session.completed',
        created: Math.floor(Date.now() / 1000),
        data: { object: { id: 'cs_test_x', payment_intent: 'pi_test_x', payment_status: 'paid', amount_total: amount, metadata: { orderId } } },
    });
}

describe('payment confirmation (A6)', () => {
    it('accepts only correctly signed, recent webhooks', async () => {
        const body = completedEvent('IV-1', 100);
        expect((await verifySignature(body, await signPayload(body, MOCK_WEBHOOK_SECRET), MOCK_WEBHOOK_SECRET)).valid).toBe(true);
        expect((await verifySignature(body, null, MOCK_WEBHOOK_SECRET)).valid).toBe(false);
        expect((await verifySignature(body, await signPayload(body, 'whsec_wrong'), MOCK_WEBHOOK_SECRET)).valid).toBe(false);
        expect((await verifySignature(body.replace('100', '1'), await signPayload(body, MOCK_WEBHOOK_SECRET), MOCK_WEBHOOK_SECRET)).valid).toBe(false);
        const old = Math.floor(Date.now() / 1000) - 3600;
        expect((await verifySignature(body, await signPayload(body, MOCK_WEBHOOK_SECRET, old), MOCK_WEBHOOK_SECRET)).valid).toBe(false);
    });

    it('marks the order Paid and takes the stock when the test card succeeds', async () => {
        const user = await loginAsAthlete();
        const order = await placeOrder(user, [line(HEX_10KG.id, 2)]);
        expect(currentStock(HEX_10KG.id)).toBe(HEX_10KG.stock); // nothing taken before payment

        const result = await pay(order.id);
        expect(result.ok).toBe(true);
        const saved = findOrder(order.id)!;
        expect(saved.status).toBe('paid');
        expect(saved.payment?.paymentIntentId).toMatch(/^pi_/);
        expect(currentStock(HEX_10KG.id)).toBe(HEX_10KG.stock - 2);
    });

    it('keeps the order Unpaid with the reason when the card is declined', async () => {
        const user = await loginAsAthlete();
        const order = await placeOrder(user, [line(HEX_10KG.id, 1)]);
        const result = await pay(order.id, DECLINED_CARD);
        expect(result.ok).toBe(false);
        expect(findOrder(order.id)!.status).toBe('unpaid');
        expect(findOrder(order.id)!.payment?.lastError).toBe('Cardul a fost refuzat.');
        expect(currentStock(HEX_10KG.id)).toBe(HEX_10KG.stock);
    });

    it('handles a webhook delivered twice only once', async () => {
        const user = await loginAsAthlete();
        const order = await placeOrder(user, [line(HEX_10KG.id, 1)]);
        const body = completedEvent(order.id, order.totalCents, 'evt_duplicate');
        const signature = await signPayload(body, MOCK_WEBHOOK_SECRET);

        expect((await handleStripeWebhook(body, signature)).status).toBe(200);
        expect((await handleStripeWebhook(body, signature)).status).toBe(200);
        expect(findOrder(order.id)!.status).toBe('paid');
        expect(currentStock(HEX_10KG.id)).toBe(HEX_10KG.stock - 1); // taken once, not twice
    });

    it('rejects a payment whose amount differs from the order total', async () => {
        const user = await loginAsAthlete();
        const order = await placeOrder(user, [line(HEX_10KG.id, 1)]);
        const body = completedEvent(order.id, 100);
        const response = await handleStripeWebhook(body, await signPayload(body, MOCK_WEBHOOK_SECRET));
        expect(response.status).toBe(400);
        expect(findOrder(order.id)!.status).toBe('unpaid');
    });
});
