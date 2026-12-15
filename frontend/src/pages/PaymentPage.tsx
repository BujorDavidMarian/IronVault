import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { cancelSandboxSession, getSandboxSession, paySandboxSession, pathOf } from '../api/payments';
import { TEST_CARDS } from '../mocks/stripeSandbox';
import { useAsync } from '../hooks/useAsync';
import { useAuth } from '../hooks/useAuth';
import { formatPrice } from '../lib/format';

const inputClass =
    'w-full rounded-md border border-line bg-white px-3 py-2.5 text-sm tabular-nums focus:border-ink focus:outline-hidden';

// "4242424242424242" → "4242 4242 4242 4242" while typing.
function formatCardNumber(value: string) {
    return value.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ');
}

// "1229" → "12 / 29"
function formatExpiry(value: string) {
    const digits = value.replace(/\D/g, '').slice(0, 4);
    return digits.length > 2 ? `${digits.slice(0, 2)} / ${digits.slice(2)}` : digits;
}

function Message({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className="mx-auto max-w-md py-24 text-center">
            <p className="text-lg font-medium">{title}</p>
            <div className="mt-6">{children}</div>
        </div>
    );
}

// Mock of Stripe's hosted Checkout page (A6). Shown only while VITE_USE_MOCK is on;
// with the real backend the customer goes to checkout.stripe.com instead.
export default function PaymentPage() {
    const { sessionId = '' } = useParams();
    const navigate = useNavigate();
    const { user } = useAuth();
    const { data: session, loading } = useAsync(`pay:${sessionId}`, () => getSandboxSession(sessionId));

    const [number, setNumber] = useState('');
    const [expiry, setExpiry] = useState('');
    const [cvc, setCvc] = useState('');
    const [name, setName] = useState('');
    const [paying, setPaying] = useState(false);
    const [error, setError] = useState<string | null>(null);

    if (loading) return <div className="mx-auto mt-16 h-96 max-w-3xl animate-pulse rounded-xl bg-line" aria-hidden="true" />;

    if (!session) {
        return (
            <Message title="Sesiunea de plată nu a fost găsită.">
                <Link to="/" className="text-sm font-medium text-accent hover:underline">Înapoi la magazin</Link>
            </Message>
        );
    }
    if (session.status !== 'open') {
        const orderPath = `/order/${session.orderId}`;
        return (
            <Message title={session.status === 'complete' ? 'Această sesiune a fost deja plătită.' : 'Sesiunea de plată a expirat.'}>
                <Link to={orderPath} className="text-sm font-medium text-accent hover:underline">Vezi comanda {session.orderId}</Link>
            </Message>
        );
    }

    async function pay(event: FormEvent) {
        event.preventDefault();
        setPaying(true);
        setError(null);
        const result = await paySandboxSession(sessionId, { number, expiry, cvc, name });
        if (result.ok) {
            navigate(pathOf(result.redirectTo), { replace: true });
        } else {
            setError(result.message);
            setPaying(false);
        }
    }

    async function cancel() {
        const cancelUrl = await cancelSandboxSession(sessionId);
        navigate(cancelUrl ? pathOf(cancelUrl) : '/', { replace: true });
    }

    function fillTestCard(cardNumber: string) {
        setNumber(cardNumber);
        setExpiry('12 / 34');
        setCvc('123');
        if (!name) setName(user?.name ?? 'Client Test');
        setError(null);
    }

    return (
        <div className="min-h-dvh bg-white">
            <div className="bg-amber-400 py-1 text-center text-xs font-semibold uppercase tracking-wider text-amber-950">
                Mod de test · Sandbox Stripe simulat · Nu se debitează bani reali
            </div>

            <div className="mx-auto grid max-w-4xl gap-10 px-4 py-10 md:grid-cols-2 md:gap-16 md:py-16">
                <section>
                    <button type="button" onClick={cancel} className="text-sm text-muted hover:text-ink">
                        ← Înapoi la IronVault
                    </button>
                    <p className="mt-6 text-sm text-muted">Plătești comanda {session.orderId}</p>
                    <p className="mt-1 text-4xl font-semibold tabular-nums">{formatPrice(session.amountTotal)}</p>

                    <ul className="mt-8 divide-y divide-line border-y border-line text-sm">
                        {session.lineItems.map((item) => (
                            <li key={item.name} className="flex gap-3 py-3">
                                <span className="flex-1">
                                    {item.name}
                                    {item.quantity > 1 && <span className="text-muted"> × {item.quantity}</span>}
                                </span>
                                <span className="tabular-nums">{formatPrice(item.amountCents)}</span>
                            </li>
                        ))}
                    </ul>
                </section>

                <section>
                    <form onSubmit={pay} className="space-y-4">
                        <h1 className="text-lg font-semibold">Plătește cu cardul</h1>

                        <label className="block text-sm">
                            <span className="mb-1 block text-muted">Email</span>
                            <input value={user?.email ?? ''} readOnly className={`${inputClass} bg-paper text-muted`} />
                        </label>

                        <fieldset className="text-sm">
                            <legend className="mb-1 text-muted">Detaliile cardului</legend>
                            <input
                                aria-label="Numărul cardului"
                                inputMode="numeric"
                                autoComplete="off"
                                placeholder="1234 1234 1234 1234"
                                value={number}
                                onChange={(e) => setNumber(formatCardNumber(e.target.value))}
                                className={`${inputClass} rounded-b-none`}
                                required
                            />
                            <div className="grid grid-cols-2">
                                <input
                                    aria-label="Data expirării"
                                    inputMode="numeric"
                                    autoComplete="off"
                                    placeholder="LL / AA"
                                    value={expiry}
                                    onChange={(e) => setExpiry(formatExpiry(e.target.value))}
                                    className={`${inputClass} -mt-px rounded-t-none rounded-r-none`}
                                    required
                                />
                                <input
                                    aria-label="CVC"
                                    inputMode="numeric"
                                    autoComplete="off"
                                    placeholder="CVC"
                                    value={cvc}
                                    onChange={(e) => setCvc(e.target.value.replace(/\D/g, '').slice(0, 4))}
                                    className={`${inputClass} -mt-px -ml-px rounded-t-none rounded-l-none`}
                                    required
                                />
                            </div>
                        </fieldset>

                        <label className="block text-sm">
                            <span className="mb-1 block text-muted">Numele de pe card</span>
                            <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} required />
                        </label>

                        {error && (
                            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                                {error}
                            </p>
                        )}

                        <button
                            type="submit"
                            disabled={paying}
                            className="w-full rounded-md bg-ink py-3 text-sm font-semibold text-paper hover:bg-ink/90 disabled:opacity-60"
                        >
                            {paying ? 'Se procesează…' : `Plătește ${formatPrice(session.amountTotal)}`}
                        </button>
                    </form>

                    <div className="mt-8 rounded-lg border border-dashed border-line p-4 text-sm">
                        <p className="font-medium">Carduri de test</p>
                        <p className="mt-1 text-xs text-muted">Orice dată din viitor și orice CVC de 3 cifre.</p>
                        <ul className="mt-3 space-y-2">
                            {TEST_CARDS.map((card) => (
                                <li key={card.number}>
                                    <button
                                        type="button"
                                        onClick={() => fillTestCard(card.number)}
                                        className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left hover:bg-paper"
                                    >
                                        <span className="font-mono text-xs tabular-nums">{card.number}</span>
                                        <span className="text-xs text-muted">{card.label}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                </section>
            </div>
        </div>
    );
}
