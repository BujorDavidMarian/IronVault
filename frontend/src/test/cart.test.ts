import { describe, expect, it } from 'vitest';
import { fetchCart, recalculateCart, updateCartItemApi } from '../api/cart';
import { liveProducts } from '../mocks/inventory';
import { ADJUSTABLE, BUMPER_SOLD_OUT, HEX_10KG } from './helpers';

describe('cart management (A3)', () => {
    it('clamps a quantity above the stock down to what is available', () => {
        const cart = recalculateCart([{ productId: ADJUSTABLE.id, quantity: 10 }], liveProducts());
        expect(cart.items[0].quantity).toBe(ADJUSTABLE.stock);
    });

    it('drops products that are sold out or no longer exist', () => {
        const cart = recalculateCart(
            [
                { productId: BUMPER_SOLD_OUT.id, quantity: 1 },
                { productId: 9999, quantity: 1 },
                { productId: HEX_10KG.id, quantity: 1 },
            ],
            liveProducts(),
        );
        expect(cart.items.map((i) => i.productId)).toEqual([HEX_10KG.id]);
    });

    it('computes item count and subtotal from catalog prices', async () => {
        await updateCartItemApi(HEX_10KG.id, 2);
        const cart = await updateCartItemApi(ADJUSTABLE.id, 1);
        expect(cart.itemCount).toBe(3);
        expect(cart.subtotalCents).toBe(2 * HEX_10KG.priceCents + ADJUSTABLE.priceCents);
    });

    it('keeps the cart between page loads and removes items set to 0', async () => {
        await updateCartItemApi(HEX_10KG.id, 2);
        expect((await fetchCart()).itemCount).toBe(2);
        await updateCartItemApi(HEX_10KG.id, 0);
        expect((await fetchCart()).items).toHaveLength(0);
    });
});
