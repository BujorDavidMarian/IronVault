import { useState } from 'react';
import { Link } from 'react-router';
import type { Order, OrderStatus } from '../../types';
import { NEXT_STATUS, advanceOrderStatus, listAllOrders } from '../../api/admin';
import { canCancel, cancelOrder } from '../../api/orders';
import { useAsync } from '../../hooks/useAsync';
import { formatPrice } from '../../lib/format';
import OrderStatusBadge from '../../components/OrderStatusBadge';

const dateFormat = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'short', timeStyle: 'short' });

const filters: { id: OrderStatus | 'all'; label: string }[] = [
    { id: 'all', label: 'Toate' },
    { id: 'paid', label: 'De expediat' },
    { id: 'shipped', label: 'Expediate' },
    { id: 'delivered', label: 'Livrate' },
    { id: 'unpaid', label: 'Neplătite' },
    { id: 'cancelled', label: 'Anulate' },
];

const nextLabel: Partial<Record<OrderStatus, string>> = {
    paid: 'Marchează expediată',
    shipped: 'Marchează livrată',
};

// A9: the order pipeline. Paid orders are shipped, shipped orders delivered; anything not yet
// shipped can be cancelled (stock goes back, a paid order is refunded — see A7).
export default function AdminOrdersPage() {
    const [version, setVersion] = useState(0);
    const { data: orders, error } = useAsync(`admin-orders:${version}`, listAllOrders);
    const [filter, setFilter] = useState<OrderStatus | 'all'>('all');
    const [busyId, setBusyId] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    async function act(order: Order, action: () => Promise<unknown>) {
        setBusyId(order.id);
        setActionError(null);
        try {
            await action();
        } catch (err) {
            setActionError(`${order.id}: ${err instanceof Error ? err.message : 'Operația a eșuat.'}`);
        } finally {
            setBusyId(null);
            setVersion((v) => v + 1);
        }
    }

    function cancel(order: Order) {
        const question =
            order.status === 'paid'
                ? `Anulezi comanda ${order.id}? Produsele revin în stoc și clientul primește banii înapoi.`
                : `Anulezi comanda ${order.id}?`;
        if (window.confirm(question)) void act(order, () => cancelOrder(order.id));
    }

    const count = (id: OrderStatus | 'all') => orders?.filter((o) => id === 'all' || o.status === id).length ?? 0;
    const shown = orders?.filter((o) => filter === 'all' || o.status === filter);

    return (
        <div>
            <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4" role="tablist">
                {filters.map((f) => (
                    <button
                        key={f.id}
                        type="button"
                        role="tab"
                        aria-selected={filter === f.id}
                        onClick={() => setFilter(f.id)}
                        className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm transition-colors ${
                            filter === f.id ? 'border-ink bg-ink text-paper' : 'border-line hover:border-muted'
                        }`}
                    >
                        {f.label} <span className="tabular-nums opacity-70">{count(f.id)}</span>
                    </button>
                ))}
            </div>

            {actionError && (
                <p role="alert" className="mt-4 text-sm text-red-700">
                    {actionError}
                </p>
            )}

            {error ? (
                <p role="alert" className="py-12 text-center text-sm">Nu am putut încărca comenzile.</p>
            ) : !shown ? (
                <div className="mt-6 h-64 animate-pulse rounded-xl bg-line" aria-hidden="true" />
            ) : shown.length === 0 ? (
                <p className="py-12 text-center text-sm text-muted">Nicio comandă.</p>
            ) : (
                <ul className="mt-4 space-y-3">
                    {shown.map((order) => {
                        const next = NEXT_STATUS[order.status];
                        const units = order.items.reduce((sum, i) => sum + i.quantity, 0);
                        return (
                            <li key={order.id} className="rounded-xl border border-line bg-white/60 p-4">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <Link to={`/order/${order.id}`} className="font-medium hover:underline">
                                            {order.id}
                                        </Link>
                                        <p className="text-sm text-muted">
                                            {dateFormat.format(new Date(order.createdAt))} · {order.address.fullName}, {order.address.city}
                                        </p>
                                    </div>
                                    <OrderStatusBadge status={order.status} />
                                </div>

                                <p className="mt-2 truncate text-sm">
                                    {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                                </p>

                                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
                                    <span className="text-sm">
                                        <span className="text-muted">{units} buc. · </span>
                                        <span className="font-semibold tabular-nums">{formatPrice(order.totalCents)}</span>
                                    </span>
                                    <div className="flex flex-wrap gap-2">
                                        {canCancel(order) && (
                                            <button
                                                type="button"
                                                disabled={busyId === order.id}
                                                onClick={() => cancel(order)}
                                                className="rounded-full px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                                            >
                                                Anulează
                                            </button>
                                        )}
                                        {next && (
                                            <button
                                                type="button"
                                                disabled={busyId === order.id}
                                                onClick={() => act(order, () => advanceOrderStatus(order.id, order.status))}
                                                className="rounded-full bg-ink px-3.5 py-1.5 text-sm font-semibold text-paper hover:bg-ink/90 disabled:opacity-50"
                                            >
                                                {busyId === order.id ? 'Se salvează…' : nextLabel[order.status]}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}
