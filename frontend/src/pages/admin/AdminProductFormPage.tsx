import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Category, Product } from '../../types';
import { getAdminProduct, listAdminCategories, prepareProductImage, saveProduct } from '../../api/admin';
import { useAsync } from '../../hooks/useAsync';
import ProductTile from '../../components/ProductTile';
import NotFoundPage from '../NotFoundPage';

const inputClass = 'w-full rounded-md border border-line bg-white px-3 py-2 text-sm focus:border-ink focus:outline-hidden';

// "349,00" or "349.5" → 34900 / 34950. NaN when it isn't a price.
function parsePrice(text: string) {
    const clean = text.trim().replace(/\s/g, '').replace(',', '.');
    return /^\d+(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : NaN;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
    return (
        <label className="block text-sm">
            <span className="mb-1 block font-medium">{label}</span>
            {children}
            {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
        </label>
    );
}

type SpecRow = { key: string; value: string };

function ProductForm({ product, categories }: { product: Product | null; categories: Category[] }) {
    const navigate = useNavigate();
    const [name, setName] = useState(product?.name ?? '');
    const [categorySlug, setCategorySlug] = useState(product?.categorySlug ?? categories[0]?.slug ?? '');
    const [price, setPrice] = useState(product ? (product.priceCents / 100).toFixed(2).replace('.', ',') : '');
    const [stock, setStock] = useState(String(product?.stock ?? 0));
    const [highlight, setHighlight] = useState(product?.highlight ?? '');
    const [description, setDescription] = useState(product?.description ?? '');
    const [specs, setSpecs] = useState<SpecRow[]>(
        product ? Object.entries(product.specs).map(([key, value]) => ({ key, value })) : [{ key: '', value: '' }],
    );
    const [imageUrl, setImageUrl] = useState(product?.imageUrl);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function chooseImage(file: File | undefined) {
        if (!file) return;
        setError(null);
        try {
            setImageUrl(await prepareProductImage(file));
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Imaginea nu a putut fi încărcată.');
        }
    }

    function updateSpec(index: number, change: Partial<SpecRow>) {
        setSpecs((rows) => rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
    }

    async function submit(event: FormEvent) {
        event.preventDefault();
        const priceCents = parsePrice(price);
        if (Number.isNaN(priceCents)) return setError('Prețul trebuie scris ca număr, ex. 349,00.');
        if (!/^\d+$/.test(stock.trim())) return setError('Stocul trebuie să fie un număr întreg.');

        setSaving(true);
        setError(null);
        try {
            await saveProduct(
                {
                    name,
                    categorySlug,
                    priceCents,
                    stock: Number(stock),
                    highlight,
                    description,
                    specs: Object.fromEntries(specs.map((s) => [s.key, s.value])),
                    imageUrl,
                },
                product?.id,
            );
            navigate('/admin', { replace: true });
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Produsul nu a putut fi salvat.');
            setSaving(false);
        }
    }

    const preview = { id: 0, slug: '', name, categorySlug, priceCents: 0, stock: 0, highlight: highlight || '—', description, specs: {}, imageUrl };

    return (
        <form onSubmit={submit} className="grid gap-8 md:grid-cols-[1fr_16rem]">
            <div className="space-y-4">
                <Field label="Nume">
                    <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} required maxLength={120} />
                </Field>

                <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Categorie">
                        <select value={categorySlug} onChange={(e) => setCategorySlug(e.target.value)} className={inputClass}>
                            {categories.map((c) => (
                                <option key={c.slug} value={c.slug}>
                                    {c.name}
                                </option>
                            ))}
                        </select>
                    </Field>
                    <Field label="Specificație pe card" hint="Afișată mare pe card, ex. „20 kg”, „7 mm”.">
                        <input value={highlight} onChange={(e) => setHighlight(e.target.value)} className={inputClass} required maxLength={16} />
                    </Field>
                    <Field label="Preț (RON)">
                        <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="349,00" className={`${inputClass} tabular-nums`} required />
                    </Field>
                    <Field label="Stoc (bucăți)" hint={product ? 'Stocul curent, după vânzări.' : undefined}>
                        <input value={stock} onChange={(e) => setStock(e.target.value)} inputMode="numeric" className={`${inputClass} tabular-nums`} required />
                    </Field>
                </div>

                <Field label="Descriere">
                    <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className={inputClass} required />
                </Field>

                <fieldset className="text-sm">
                    <legend className="mb-1 font-medium">Specificații tehnice</legend>
                    <div className="space-y-2">
                        {specs.map((row, i) => (
                            <div key={i} className="flex gap-2">
                                <input
                                    value={row.key}
                                    onChange={(e) => updateSpec(i, { key: e.target.value })}
                                    placeholder="ex. Greutate"
                                    aria-label={`Specificația ${i + 1}: denumire`}
                                    className={`${inputClass} w-2/5`}
                                />
                                <input
                                    value={row.value}
                                    onChange={(e) => updateSpec(i, { value: e.target.value })}
                                    placeholder="ex. 20 kg"
                                    aria-label={`Specificația ${i + 1}: valoare`}
                                    className={`${inputClass} min-w-0 flex-1`}
                                />
                                <button
                                    type="button"
                                    onClick={() => setSpecs((rows) => rows.filter((_, j) => j !== i))}
                                    aria-label={`Șterge specificația ${i + 1}`}
                                    className="shrink-0 rounded-md px-2 text-muted hover:bg-line/50 hover:text-ink"
                                >
                                    ×
                                </button>
                            </div>
                        ))}
                    </div>
                    <button
                        type="button"
                        onClick={() => setSpecs((rows) => [...rows, { key: '', value: '' }])}
                        className="mt-2 text-sm font-medium text-accent hover:underline"
                    >
                        + Adaugă specificație
                    </button>
                </fieldset>

                {error && (
                    <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                        {error}
                    </p>
                )}

                <div className="flex flex-wrap gap-3">
                    <button type="submit" disabled={saving} className="rounded-full bg-ink px-6 py-2.5 text-sm font-semibold text-paper hover:bg-ink/90 disabled:opacity-50">
                        {saving ? 'Se salvează…' : product ? 'Salvează modificările' : 'Adaugă produsul'}
                    </button>
                    <Link to="/admin" className="rounded-full px-5 py-2.5 text-sm font-medium hover:bg-line/50">
                        Renunță
                    </Link>
                </div>
            </div>

            <div className="space-y-3 text-sm md:order-none">
                <p className="font-medium">Imagine</p>
                <ProductTile product={preview} />
                <label className="block cursor-pointer rounded-md border border-dashed border-line px-3 py-2 text-center hover:border-ink">
                    {imageUrl ? 'Schimbă imaginea' : 'Încarcă o imagine'}
                    <input type="file" accept="image/*" className="sr-only" onChange={(e) => chooseImage(e.target.files?.[0])} />
                </label>
                {imageUrl && (
                    <button type="button" onClick={() => setImageUrl(undefined)} className="w-full text-center text-red-700 hover:underline">
                        Elimină imaginea
                    </button>
                )}
                <p className="text-xs text-muted">JPG, PNG sau WebP, maxim 8 MB. Se micșorează automat la 1000 px.</p>
            </div>
        </form>
    );
}

export default function AdminProductFormPage() {
    const { id } = useParams();
    const isNew = id === undefined;
    const { data: categories } = useAsync('admin-categories', listAdminCategories);
    const { data: product, loading } = useAsync(`admin-product:${id ?? 'new'}`, () =>
        isNew ? Promise.resolve(null) : getAdminProduct(Number(id)),
    );

    if (!isNew && !loading && product === null) return <NotFoundPage />;

    return (
        <div>
            <Link to="/admin" className="text-sm text-muted hover:text-ink">
                ← Produse
            </Link>
            <h2 className="mt-2 mb-6 text-xl font-semibold">{isNew ? 'Produs nou' : `Editează: ${product?.name ?? ''}`}</h2>
            {!categories || loading ? (
                <div className="h-96 animate-pulse rounded-xl bg-line" aria-hidden="true" />
            ) : (
                <ProductForm key={id ?? 'new'} product={product ?? null} categories={categories} />
            )}
        </div>
    );
}
