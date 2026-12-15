import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import type { OrderStatus } from '../types';
import { listMyOrders } from '../api/orders';
import { useAsync } from '../hooks/useAsync';
import { useAuth } from '../hooks/useAuth';
import OrderCard from '../components/OrderCard';

type Filter = 'all' | 'active' | OrderStatus;

const filters: { id: Filter; label: string }[] = [
    { id: 'all', label: 'Toate' },
    { id: 'active', label: 'În desfășurare' },
    { id: 'delivered', label: 'Livrate' },
    { id: 'cancelled', label: 'Anulate' },
];

function matches(filter: Filter, status: OrderStatus) {
    if (filter === 'all') return true;
    if (filter === 'active') return status === 'unpaid' || status === 'paid' || status === 'shipped';
    return status === filter;
}

// A8: every order the customer has placed, newest first.
export default function OrdersPage() {
    const { user, isLoading: authLoading } = useAuth();
    const { data: orders, error } = useAsync(`my-orders:${user?.id ?? ''}`, () =>
        user ? listMyOrders(user.id) : Promise.resolve([]),
    );
    const [filter, setFilter] = useState<Filter>('all');

    if (!authLoading && !user) return <Navigate to="/login?next=/account/orders" replace />;

    const shown = orders?.filter((o) => matches(filter, o.status));

    return (
        <div className="mx-auto max-w-2xl">
            <Link to="/account" className="text-sm text-muted hover:text-ink">
                ← Contul meu
            </Link>
            <h1 className="mt-2 font-display text-3xl font-bold uppercase sm:text-4xl">Comenzile mele</h1>

            {orders && orders.length > 0 && (
                <div className="no-scrollbar -mx-4 mt-6 flex gap-2 overflow-x-auto px-4" role="tablist">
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
                            {f.label}
                        </button>
                    ))}
                </div>
            )}

            <div className="mt-6">
                {error ? (
                    <p role="alert" className="py-12 text-center text-sm">Nu am putut încărca comenzile.</p>
                ) : !orders ? (
                    <div className="space-y-3" aria-hidden="true">
                        {[0, 1, 2].map((i) => (
                            <div key={i} className="h-36 animate-pulse rounded-xl bg-line" />
                        ))}
                    </div>
                ) : orders.length === 0 ? (
                    <div className="py-16 text-center">
                        <p className="text-lg font-medium">Nu ai plasat încă nicio comandă</p>
                        <Link to="/" className="mt-6 inline-block rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-paper">
                            Începe cumpărăturile
                        </Link>
                    </div>
                ) : shown && shown.length === 0 ? (
                    <p className="py-12 text-center text-sm text-muted">Nicio comandă în această categorie.</p>
                ) : (
                    <ul className="space-y-3">
                        {shown?.map((order) => (
                            <li key={order.id}>
                                <OrderCard order={order} />
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}
