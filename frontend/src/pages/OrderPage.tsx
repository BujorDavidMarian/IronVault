import { useEffect, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { canCancel, cancelOrder, getOrder } from '../api/orders';
import { useAsync } from '../hooks/useAsync';
import { useAuth } from '../hooks/useAuth';
import { shippingMethodsFor } from '../lib/shipping';
import { formatAddress } from '../lib/format';
import OrderBreakdown from '../components/OrderBreakdown';
import OrderStatusBadge from '../components/OrderStatusBadge';
import PaymentPanel from '../components/PaymentPanel';
import NotFoundPage from './NotFoundPage';

const dateFormat = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'long', timeStyle: 'short' });

// After Stripe sends the customer back, the webhook may arrive a little later: ask again for ~15 s.
const CONFIRM_POLL_MS = 1500;
const CONFIRM_POLL_TRIES = 10;

export default function OrderPage() {
    const { id = '' } = useParams();
    const { user, isLoading: authLoading } = useAuth();
    const [params] = useSearchParams();
    const returnedWith = params.get('payment');
    const [poll, setPoll] = useState(0);
    const [version, setVersion] = useState(0); // bumped after a change, to load the order again
    const { data: order, loading } = useAsync(`order:${id}:${poll}:${version}`, () => getOrder(id));
    const [cancelling, setCancelling] = useState(false);
    const [cancelError, setCancelError] = useState<string | null>(null);

    const waitingForWebhook = returnedWith === 'success' && order?.id === id && order.status === 'unpaid';
    const confirming = waitingForWebhook && poll < CONFIRM_POLL_TRIES;
    useEffect(() => {
        if (!confirming || loading) return;
        const timer = setTimeout(() => setPoll((n) => n + 1), CONFIRM_POLL_MS);
        return () => clearTimeout(timer);
    }, [confirming, loading]);

    if (!authLoading && !user) return <Navigate to={`/login?next=/order/${id}`} replace />;
    // Unknown order, or someone else's: show 404 rather than revealing it exists.
    if (!authLoading && !loading && (order === null || (order && order.userId !== user?.id && user?.role !== 'admin'))) return <NotFoundPage />;
    if (authLoading || !order || order.id !== id) {
        return <div className="mx-auto h-64 max-w-2xl animate-pulse rounded-xl bg-line" aria-hidden="true" />;
    }

    async function cancel() {
        if (!order) return;
        const question =
            order.status === 'paid'
                ? 'Anulezi comanda? Produsele revin în stoc, iar suma plătită îți va fi rambursată.'
                : 'Anulezi comanda?';
        if (!window.confirm(question)) return;

        setCancelling(true);
        setCancelError(null);
        try {
            await cancelOrder(order.id);
            setVersion((v) => v + 1);
        } catch (err) {
            setCancelError(err instanceof Error ? err.message : 'Comanda nu a putut fi anulată.');
        } finally {
            setCancelling(false);
        }
    }

    const shippingName = shippingMethodsFor(order.subtotalCents).find((m) => m.id === order.shippingMethod)?.name;

    return (
        <article className="mx-auto max-w-2xl">
            <Link to="/account/orders" className="text-sm text-muted hover:text-ink">
                ← Comenzile mele
            </Link>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="mt-2">
                    <p className="text-sm text-muted">{dateFormat.format(new Date(order.createdAt))}</p>
                    <h1 className="mt-1 font-display text-3xl font-bold uppercase sm:text-4xl">Comanda {order.id}</h1>
                </div>
                <OrderStatusBadge status={order.status} />
            </div>

            <div className="mt-6">
                <PaymentPanel order={order} returnedWith={returnedWith} confirming={confirming} />
            </div>

            <div className="mt-8 grid gap-6 text-sm sm:grid-cols-2">
                <div>
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Livrare la</h2>
                    <p className="mt-2 font-medium">{order.address.fullName}</p>
                    <p className="text-muted">{formatAddress(order.address)}</p>
                    <p className="text-muted tabular-nums">{order.address.phone}</p>
                </div>
                <div>
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Metoda de livrare</h2>
                    <p className="mt-2 font-medium">{shippingName}</p>
                </div>
            </div>

            <div className="mt-8">
                <OrderBreakdown
                    items={order.items}
                    subtotalCents={order.subtotalCents}
                    shippingCents={order.shippingCents}
                />
            </div>

            {cancelError && (
                <p role="alert" className="mt-4 text-sm text-red-700">
                    {cancelError}
                </p>
            )}
            <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link to="/" className="inline-block rounded-full border border-ink px-5 py-2.5 text-sm font-medium hover:bg-ink hover:text-paper">
                    Continuă cumpărăturile
                </Link>
                {canCancel(order) && (
                    <button
                        type="button"
                        onClick={cancel}
                        disabled={cancelling}
                        className="rounded-full px-5 py-2.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                    >
                        {cancelling ? 'Se anulează…' : 'Anulează comanda'}
                    </button>
                )}
            </div>
        </article>
    );
}