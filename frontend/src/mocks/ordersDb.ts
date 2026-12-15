import type { Order } from '../types';

// The "orders table" of the mock backend. Only mock code (api/* in mock mode and the
// fake Stripe webhook) touches it; the real backend keeps orders in PostgreSQL.
const ORDERS_STORAGE_KEY = 'ironvault_orders_v1';

export function readOrders(): Order[] {
    try {
        const raw = localStorage.getItem(ORDERS_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function writeOrders(orders: Order[]) {
    try {
        localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(orders));
    } catch {
        // storage disabled or full
    }
}

export function findOrder(id: string): Order | null {
    return readOrders().find((o) => o.id === id) ?? null;
}

// Read-modify-write of one order. Returns the saved order, or null if it doesn't exist.
export function updateOrder(id: string, change: (order: Order) => Order): Order | null {
    const orders = readOrders();
    const index = orders.findIndex((o) => o.id === id);
    if (index === -1) return null;
    orders[index] = change(orders[index]);
    writeOrders(orders);
    return orders[index];
}

// Stands in for stripe.refunds.create({ payment_intent }) — returns the refund id.
export function refundId() {
    return `re_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
}
