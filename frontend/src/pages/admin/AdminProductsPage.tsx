import { useState } from 'react';
import { Link } from 'react-router';
import { deleteProduct, listAdminCategories, listAdminProducts } from '../../api/admin';
import { useAsync } from '../../hooks/useAsync';
import { formatPrice } from '../../lib/format';
import ProductTile from '../../components/ProductTile';
import StockBadge from '../../components/StockBadge';

function normalize(text: string) {
    return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

export default function AdminProductsPage() {
    const [version, setVersion] = useState(0);
    const { data: products, error } = useAsync(`admin-products:${version}`, listAdminProducts);
    const { data: categories } = useAsync('admin-categories', listAdminCategories);
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState('');
    const [actionError, setActionError] = useState<string | null>(null);

    const shown = products?.filter(
        (p) => (!category || p.categorySlug === category) && normalize(p.name).includes(normalize(query.trim())),
    );

    async function remove(id: number, name: string) {
        if (!window.confirm(`Ștergi produsul „${name}”? Comenzile vechi îl păstrează în istoric.`)) return;
        setActionError(null);
        try {
            await deleteProduct(id);
            setVersion((v) => v + 1);
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'Produsul nu a putut fi șters.');
        }
    }

    return (
        <div>
            <div className="flex flex-wrap items-center gap-3">
                <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Caută produs"
                    aria-label="Caută produs"
                    className="min-w-0 flex-1 rounded-md border border-line bg-white px-3 py-2 text-sm focus:border-ink focus:outline-hidden"
                />
                <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    aria-label="Filtrează după categorie"
                    className="rounded-md border border-line bg-white px-3 py-2 text-sm"
                >
                    <option value="">Toate categoriile</option>
                    {categories?.map((c) => (
                        <option key={c.slug} value={c.slug}>
                            {c.name}
                        </option>
                    ))}
                </select>
                <Link to="/admin/products/new" className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper hover:bg-ink/90">
                    + Produs nou
                </Link>
            </div>

            {actionError && (
                <p role="alert" className="mt-4 text-sm text-red-700">
                    {actionError}
                </p>
            )}

            {error ? (
                <p role="alert" className="py-12 text-center text-sm">Nu am putut încărca produsele.</p>
            ) : !shown ? (
                <div className="mt-6 h-64 animate-pulse rounded-xl bg-line" aria-hidden="true" />
            ) : shown.length === 0 ? (
                <p className="py-12 text-center text-sm text-muted">Niciun produs găsit.</p>
            ) : (
                <>
                    <p className="mt-4 text-sm text-muted">{shown.length} produse</p>
                    <ul className="mt-2 divide-y divide-line border-y border-line">
                        {shown.map((p) => (
                            <li key={p.id} className="flex items-center gap-3 py-3">
                                <div className="w-16 shrink-0 sm:w-20">
                                    <ProductTile product={p} />
                                </div>
                                <div className="min-w-0 flex-1">
                                    <Link to={`/admin/products/${p.id}`} className="block truncate font-medium hover:underline">
                                        {p.name}
                                    </Link>
                                    <p className="text-xs text-muted">
                                        {categories?.find((c) => c.slug === p.categorySlug)?.name ?? p.categorySlug}
                                    </p>
                                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                                        <span className="tabular-nums">{formatPrice(p.priceCents)}</span>
                                        <span className="text-muted tabular-nums">Stoc: {p.stock}</span>
                                        <StockBadge stock={p.stock} />
                                    </div>
                                </div>
                                <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:gap-2">
                                    <Link to={`/admin/products/${p.id}`} className="rounded-md px-2 py-1 text-sm font-medium hover:bg-line/50">
                                        Editează
                                    </Link>
                                    <button
                                        type="button"
                                        onClick={() => remove(p.id, p.name)}
                                        className="rounded-md px-2 py-1 text-sm font-medium text-red-700 hover:bg-red-50"
                                    >
                                        Șterge
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </div>
    );
}
