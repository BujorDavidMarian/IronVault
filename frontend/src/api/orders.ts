import type { CartItem, DeliveryAddress, Order, ShippingMethodId } from '../types';
import { shippingCostFor } from '../lib/shipping';
import { findOrder, readOrders, refundId, updateOrder, writeOrders } from '../mocks/ordersDb';
import { liveProducts, restoreStock, withStockLock } from '../mocks/inventory';
import { getSessionUser, HttpError, requireUser } from '../mocks/session';
import { checkAddress } from '../lib/validation';
import { expireCheckoutSession } from '../mocks/stripeSandbox';
import { REAL_STRIPE, expireStripeSession, refundStripePayment, syncStripePayment } from './payments';

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';
const API_URL = import.meta.env.VITE_API_URL ?? '';

export type NewOrder = {
    userId: string;
    items: CartItem[];
    address: DeliveryAddress;
    shippingMethod: ShippingMethodId;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// "IV-MHX3K2": short, readable, unique enough for a mock.
function newOrderId() {
    return `IV-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

export async function createOrder(input: NewOrder): Promise<Order> {
    if (!USE_MOCK) {
        const res = await fetch(`${API_URL}/api/orders`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
                addressId: input.address.id,
                shippingMethod: input.shippingMethod,
            }),
        });
        if (!res.ok) throw new Error('Comanda nu a putut fi plasată.');
        return res.json() as Promise<Order>;
    }

    await wait(400);
    // A10: the order belongs to whoever is logged in, not to whatever id the request names.
    const session = requireUser();
    if (session.id !== input.userId) throw new HttpError(403, 'Nu poți plasa comenzi pentru alt cont.');
    const addressError = checkAddress(input.address);
    if (addressError) throw new Error(addressError);
    if (input.items.length === 0 || input.items.length > 50) throw new Error('Coșul este gol.');

    // A10: prices and names come from the catalog, never from the browser's cart.
    const catalog = liveProducts();
    const items = input.items.map((line) => {
        const product = catalog.find((p) => p.id === line.productId);
        if (!product) throw new Error('Un produs din coș nu mai există. Reîncarcă coșul.');
        if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99) throw new Error('Cantitate invalidă.');
        const { id: productId, slug, name, highlight, categorySlug, priceCents } = product;
        return { productId, slug, name, highlight, categorySlug, priceCents, quantity: line.quantity };
    });

    const subtotalCents = items.reduce((sum, item) => sum + item.priceCents * item.quantity, 0);
    const shippingCents = shippingCostFor(input.shippingMethod, subtotalCents);
    const { id: _id, isDefault: _isDefault, ...address } = input.address;

    const order: Order = {
        id: newOrderId(),
        userId: session.id,
        createdAt: new Date().toISOString(),
        status: 'unpaid',
        items,
        address,
        shippingMethod: input.shippingMethod,
        subtotalCents,
        shippingCents,
        totalCents: subtotalCents + shippingCents,
        payment: { provider: 'stripe' },
    };

    writeOrders([order, ...readOrders()]);
    return order;
}

// A8: the logged-in customer's orders, newest first.
export async function listMyOrders(userId: string): Promise<Order[]> {
    if (!USE_MOCK) {
        const res = await fetch(`${API_URL}/api/orders`, { credentials: 'include' });
        if (!res.ok) throw new Error(`Request failed: ${res.status}`);
        return res.json() as Promise<Order[]>;
    }

    await wait(200);
    // A10: only your own orders, whatever id is asked for.
    const session = requireUser();
    if (session.id !== userId) throw new HttpError(403, 'Acces interzis.');
    const mine = () => readOrders().filter((o) => o.userId === session.id);
    // Pick up payments Stripe confirmed while the customer was elsewhere.
    await Promise.all(
        mine()
            .filter((o) => o.status === 'unpaid' && o.payment?.sessionId)
            .map((o) => syncStripePayment(o.id)),
    );
    return mine().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getOrder(id: string): Promise<Order | null> {
    if (!USE_MOCK) {
        const res = await fetch(`${API_URL}/api/orders/${encodeURIComponent(id)}`, { credentials: 'include' });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`Request failed: ${res.status}`);
        return res.json() as Promise<Order>;
    }

    await wait(150);
    // A10: someone else's order looks exactly like one that doesn't exist.
    if (!canAccess(findOrder(id))) return null;
    await syncStripePayment(id);
    return findOrder(id);
}

// The customer who placed the order, or an admin.
function canAccess(order: Order | null): order is Order {
    const user = getSessionUser();
    return !!order && !!user && (order.userId === user.id || user.role === 'admin');
}

// Orders that haven't left the warehouse can still be cancelled by the customer.
export function canCancel(order: Order) {
    return order.status === 'unpaid' || order.status === 'paid';
}

// A7: cancelling puts the units back on the shelf (if the order had taken them)
// and refunds a paid order. Runs under the stock lock, like the decrement.
export async function cancelOrder(id: string): Promise<Order> {
    if (!USE_MOCK) {
        const res = await fetch(`${API_URL}/api/orders/${encodeURIComponent(id)}/cancel`, {
            method: 'POST',
            credentials: 'include',
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.message || 'Comanda nu a putut fi anulată.');
        }
        return res.json() as Promise<Order>;
    }

    await wait(300);

    // With real Stripe, the money goes back first: if the refund fails, nothing is cancelled.
    const before = findOrder(id);
    if (!canAccess(before)) throw new Error('Comanda nu există.');
    const stripeRefund = REAL_STRIPE && before?.status === 'paid' ? await refundStripePayment(id) : null;
    if (REAL_STRIPE && before?.status === 'unpaid') await expireStripeSession(id);

    return withStockLock(() => {
        const order = findOrder(id);
        if (!order || !canAccess(order)) throw new Error('Comanda nu există.');
        if (!canCancel(order)) throw new Error('Comanda a fost deja expediată sau anulată.');

        if (order.stockDeducted) restoreStock(order.items);
        // An unpaid order may still have a payment page open somewhere: close it.
        if (!REAL_STRIPE && order.status === 'unpaid' && order.payment?.sessionId) expireCheckoutSession(order.payment.sessionId);

        const now = new Date().toISOString();
        const refund = order.status === 'paid' ? (stripeRefund ?? { refundId: refundId(), refundedAt: now }) : {};
        return updateOrder(id, (o) => ({
            ...o,
            status: 'cancelled',
            stockDeducted: false,
            cancelledAt: now,
            cancelReason: order.status === 'paid' ? 'Anulată de client. Suma a fost rambursată integral.' : 'Anulată de client.',
            payment: { provider: 'stripe', ...o.payment, ...refund },
        }))!;
    });
}