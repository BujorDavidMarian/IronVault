import { describe, expect, it } from 'vitest';
import { FREE_SHIPPING_FROM_CENTS, shippingCostFor } from '../lib/shipping';
import { HEX_10KG, line, loginAsAthlete, placeOrder } from './helpers';

describe('order total computation (A5)', () => {
    it('charges standard shipping below 500 RON and makes it free from 500 RON', () => {
        expect(shippingCostFor('standard', FREE_SHIPPING_FROM_CENTS - 1)).toBe(1999);
        expect(shippingCostFor('standard', FREE_SHIPPING_FROM_CENTS)).toBe(0);
        expect(shippingCostFor('express', FREE_SHIPPING_FROM_CENTS)).toBe(3499);
    });

    it('builds the order total as catalog subtotal + shipping', async () => {
        const user = await loginAsAthlete();
        const order = await placeOrder(user, [line(HEX_10KG.id, 2)], 'express');
        expect(order.subtotalCents).toBe(2 * HEX_10KG.priceCents);
        expect(order.shippingCents).toBe(3499);
        expect(order.totalCents).toBe(2 * HEX_10KG.priceCents + 3499);
        expect(order.status).toBe('unpaid');
    });

    it('ignores prices sent by the browser and uses the catalog (A10)', async () => {
        const user = await loginAsAthlete();
        const tampered = { ...line(HEX_10KG.id, 1), priceCents: 1, name: 'Free dumbbell' };
        const order = await placeOrder(user, [tampered]);
        expect(order.items[0].priceCents).toBe(HEX_10KG.priceCents);
        expect(order.items[0].name).toBe('Hex Dumbbell 10 kg');
    });
});
