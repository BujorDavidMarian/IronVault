import type { CartItem, Order, ShippingMethodId, User } from '../types';
import { loginUser, logoutUser } from '../api/auth';
import { createOrder } from '../api/orders';
import { paySandboxSession, startPayment } from '../api/payments';

export const SUCCESS_CARD = { number: '4242 4242 4242 4242', expiry: '12 / 34', cvc: '123', name: 'Test' };
export const DECLINED_CARD = { ...SUCCESS_CARD, number: '4000 0000 0000 0002' };

// Seeded catalog (mocks/data.ts): ids, prices and starting stock the tests rely on.
export const HEX_10KG = { id: 1, priceCents: 18900, stock: 24 };
export const ADJUSTABLE = { id: 3, priceCents: 124900, stock: 3 };
export const BUMPER_SOLD_OUT = { id: 6 };

export async function loginAsAthlete(): Promise<User> {
    return (await loginUser('athlete@ironvault.ro', 'ironvault2026')).user;
}

export async function loginAsAdmin(): Promise<User> {
    await logoutUser();
    return (await loginUser('admin@ironvault.ro', 'admin2026')).user;
}

// Only product id + quantity matter: the backend looks up everything else in the catalog.
export function line(productId: number, quantity: number): CartItem {
    return { productId, quantity } as CartItem;
}

export async function placeOrder(user: User, items: CartItem[], shippingMethod: ShippingMethodId = 'standard'): Promise<Order> {
    return createOrder({ userId: user.id, items, address: user.addresses[0], shippingMethod });
}

export async function openPayment(orderId: string): Promise<string> {
    const { url } = await startPayment(orderId);
    return url.split('/').pop()!;
}

export async function pay(orderId: string, card = SUCCESS_CARD) {
    return paySandboxSession(await openPayment(orderId), card);
}
