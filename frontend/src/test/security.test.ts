import { describe, expect, it } from 'vitest';
import { listAllOrders, saveProduct } from '../api/admin';
import { logoutUser } from '../api/auth';
import { getOrder } from '../api/orders';
import { checkImageUrl, checkNewPassword } from '../lib/validation';
import { HEX_10KG, line, loginAsAdmin, loginAsAthlete, placeOrder } from './helpers';

describe('basic security (A10)', () => {
    it('blocks admin operations for customers and allows them for admins', async () => {
        await loginAsAthlete();
        await expect(listAllOrders()).rejects.toThrow(/doar pentru administratori/);
        await loginAsAdmin();
        await expect(listAllOrders()).resolves.toEqual([]);
    });

    it('hides an order from everyone except its owner and admins', async () => {
        const user = await loginAsAthlete();
        const order = await placeOrder(user, [line(HEX_10KG.id, 1)]);
        await logoutUser();
        expect(await getOrder(order.id)).toBeNull();
        await loginAsAdmin();
        expect((await getOrder(order.id))?.id).toBe(order.id);
    });

    it('rejects product photos that could run code', async () => {
        expect(checkImageUrl('javascript:alert(1)')).not.toBeNull();
        expect(checkImageUrl('data:text/html;base64,PHNjcmlwdD4=')).not.toBeNull();
        expect(checkImageUrl('data:image/jpeg;base64,AAAA')).toBeNull();
        await loginAsAdmin();
        await expect(
            saveProduct({ name: 'Evil bar', categorySlug: 'free-weights', priceCents: 100, stock: 1, highlight: 'x', description: 'd', specs: {}, imageUrl: 'javascript:alert(1)' }),
        ).rejects.toThrow();
    });

    it('requires strong enough passwords for new accounts', () => {
        expect(checkNewPassword('short1')).not.toBeNull();
        expect(checkNewPassword('onlyletters')).not.toBeNull();
        expect(checkNewPassword('Ironvault2026')).toBeNull();
    });
});
