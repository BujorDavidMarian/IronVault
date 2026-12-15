import { describe, expect, it } from 'vitest';
import { cancelOrder } from '../api/orders';
import { currentStock } from '../mocks/inventory';
import { findOrder } from '../mocks/ordersDb';
import { ADJUSTABLE, HEX_10KG, line, loginAsAthlete, openPayment, pay, placeOrder, SUCCESS_CARD } from './helpers';
import { paySandboxSession } from '../api/payments';

describe('stock management (A7)', () => {
    it('never oversells when two customers pay for the last units at the same time', async () => {
        const user = await loginAsAthlete();
        const first = await placeOrder(user, [line(ADJUSTABLE.id, 2)]);
        const second = await placeOrder(user, [line(ADJUSTABLE.id, 2)]);
        // Both payment pages open while 3 units are still available…
        const [s1, s2] = [await openPayment(first.id), await openPayment(second.id)];
        // …and both customers press Pay together.
        await Promise.all([paySandboxSession(s1, SUCCESS_CARD), paySandboxSession(s2, SUCCESS_CARD)]);

        const statuses = [findOrder(first.id)!.status, findOrder(second.id)!.status].sort();
        expect(statuses).toEqual(['cancelled', 'paid']);
        const loser = [findOrder(first.id)!, findOrder(second.id)!].find((o) => o.status === 'cancelled')!;
        expect(loser.payment?.refundId).toBeTruthy(); // the money goes back
        expect(currentStock(ADJUSTABLE.id)).toBe(ADJUSTABLE.stock - 2);
    });

    it('puts the units back and refunds when a paid order is cancelled', async () => {
        const user = await loginAsAthlete();
        const order = await placeOrder(user, [line(HEX_10KG.id, 3)]);
        await pay(order.id);
        expect(currentStock(HEX_10KG.id)).toBe(HEX_10KG.stock - 3);

        const cancelled = await cancelOrder(order.id);
        expect(cancelled.status).toBe('cancelled');
        expect(cancelled.payment?.refundId).toBeTruthy();
        expect(currentStock(HEX_10KG.id)).toBe(HEX_10KG.stock);
    });

    it('refuses to open payment when the stock is no longer enough', async () => {
        const user = await loginAsAthlete();
        const order = await placeOrder(user, [line(ADJUSTABLE.id, ADJUSTABLE.stock + 1)]);
        await expect(openPayment(order.id)).rejects.toThrow(/Stoc insuficient/);
    });
});
