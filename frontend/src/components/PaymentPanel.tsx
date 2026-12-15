import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { Order } from '../types';
import { startPayment, toPaymentPage } from '../api/payments';
import { formatPrice } from '../lib/format';

type Props = {
    order: Order;
    // ?payment=… that Stripe (or the checkout) added when sending the customer back.
    returnedWith: string | null;
    // True while we wait for the webhook to confirm a payment the customer just made.
    confirming: boolean;
};

const dateFormat = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'medium', timeStyle: 'short' });

// Payment state of an order (A6): confirmed, waiting for the webhook, or still to pay.
export default function PaymentPanel({ order, returnedWith, confirming }: Props) {
    const navigate = useNavigate();
    const [starting, setStarting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    if (order.status === 'paid' || order.status === 'shipped' || order.status === 'delivered') {
        return (
            <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                <p className="font-medium">Plata a fost confirmată.</p>
                {order.payment?.paidAt && (
                    <p className="mt-1 text-emerald-800">
                        {dateFormat.format(new Date(order.payment.paidAt))}
                        {order.payment.paymentIntentId && (
                            <span className="font-mono text-xs"> · {order.payment.paymentIntentId}</span>
                        )}
                    </p>
                )}
            </div>
        );
    }

    if (order.status === 'cancelled') {
        return (
            <div role="status" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
                <p className="font-medium">Comanda a fost anulată.</p>
                {order.cancelReason && <p className="mt-1">{order.cancelReason}</p>}
                {order.payment?.refundId === 'pending' ? (
                    <p className="mt-1 text-xs text-red-800">Rambursarea este în curs…</p>
                ) : (
                    order.payment?.refundId && (
                        <p className="mt-1 font-mono text-xs text-red-800">Rambursare {order.payment.refundId}</p>
                    )
                )}
            </div>
        );
    }

    if (order.status !== 'unpaid') return null;

    if (confirming) {
        return (
            <div role="status" className="flex items-center gap-3 rounded-lg border border-line bg-white p-4 text-sm">
                <span className="size-4 animate-spin rounded-full border-2 border-line border-t-ink" aria-hidden="true" />
                Confirmăm plata… Durează de obicei câteva secunde.
            </div>
        );
    }

    async function pay() {
        setStarting(true);
        setError(null);
        try {
            const { url } = await startPayment(order.id);
            toPaymentPage(url, navigate);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Plata nu a putut fi inițiată.');
            setStarting(false);
        }
    }

    const notice =
        returnedWith === 'success'
            ? 'Încă nu am primit confirmarea plății. Dacă ai plătit, reîncarcă pagina peste un minut.'
            : returnedWith === 'cancelled'
              ? 'Plata a fost anulată. Comanda este păstrată și o poți plăti oricând.'
              : returnedWith === 'error'
                ? 'Plata nu a putut fi pornită. Încearcă din nou.'
                : order.payment?.lastError
                  ? `Ultima încercare de plată a eșuat: ${order.payment.lastError}`
                  : 'Comanda așteaptă plata.';

    return (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            <p>{notice}</p>
            {error && (
                <p role="alert" className="mt-2 text-red-700">
                    {error}
                </p>
            )}
            <button
                type="button"
                onClick={pay}
                disabled={starting}
                className="mt-3 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-paper hover:bg-ink/90 disabled:opacity-50"
            >
                {starting ? 'Se deschide plata…' : `Plătește acum · ${formatPrice(order.totalCents)}`}
            </button>
        </div>
    );
}
