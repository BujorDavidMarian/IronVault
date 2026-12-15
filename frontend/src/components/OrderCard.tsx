import { Link } from 'react-router';
import type { Order } from '../types';
import { formatPrice } from '../lib/format';
import OrderStatusBadge from './OrderStatusBadge';

const dateFormat = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'medium', timeStyle: 'short' });

// One past order in the history (A8): date, products, total and live status.
export default function OrderCard({ order }: { order: Order }) {
    const units = order.items.reduce((sum, item) => sum + item.quantity, 0);

    return (
        <Link
            to={`/order/${order.id}`}
            className="block rounded-xl border border-line bg-white/60 p-4 transition-colors hover:border-ink sm:p-5"
        >
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                    <p className="font-medium">Comanda {order.id}</p>
                    <p className="text-sm text-muted">{dateFormat.format(new Date(order.createdAt))}</p>
                </div>
                <OrderStatusBadge status={order.status} />
            </div>

            <ul className="mt-3 space-y-1 text-sm">
                {order.items.map((item) => (
                    <li key={item.productId} className="flex gap-2">
                        <span className="w-7 shrink-0 text-muted tabular-nums">{item.quantity}×</span>
                        <span className="min-w-0 truncate">{item.name}</span>
                    </li>
                ))}
            </ul>

            <div className="mt-3 flex items-baseline justify-between border-t border-line pt-3 text-sm">
                <span className="text-muted">
                    {units} {units === 1 ? 'produs' : 'produse'}
                </span>
                <span className="font-semibold tabular-nums">{formatPrice(order.totalCents)}</span>
            </div>
        </Link>
    );
}
