import { useState, type FormEvent } from 'react';
import { deleteCategory, listAdminCategories, saveCategory } from '../../api/admin';
import { useAsync } from '../../hooks/useAsync';

const inputClass = 'min-w-0 flex-1 rounded-md border border-line bg-white px-3 py-2 text-sm focus:border-ink focus:outline-hidden';

export default function AdminCategoriesPage() {
    const [version, setVersion] = useState(0);
    const { data: categories, error: loadError } = useAsync(`admin-categories:${version}`, listAdminCategories);
    const [newName, setNewName] = useState('');
    const [editing, setEditing] = useState<{ slug: string; name: string } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    async function run(action: () => Promise<void>) {
        setBusy(true);
        setError(null);
        try {
            await action();
            setVersion((v) => v + 1);
            return true;
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Operația a eșuat.');
            return false;
        } finally {
            setBusy(false);
        }
    }

    async function add(event: FormEvent) {
        event.preventDefault();
        if (await run(() => saveCategory(newName))) setNewName('');
    }

    async function rename(event: FormEvent) {
        event.preventDefault();
        if (editing && (await run(() => saveCategory(editing.name, editing.slug)))) setEditing(null);
    }

    return (
        <div className="max-w-2xl">
            <form onSubmit={add} className="flex gap-2">
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Categorie nouă" aria-label="Numele categoriei noi" className={inputClass} maxLength={40} required />
                <button type="submit" disabled={busy} className="shrink-0 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper hover:bg-ink/90 disabled:opacity-50">
                    Adaugă
                </button>
            </form>

            {error && (
                <p role="alert" className="mt-3 text-sm text-red-700">
                    {error}
                </p>
            )}

            {loadError ? (
                <p role="alert" className="py-12 text-center text-sm">Nu am putut încărca categoriile.</p>
            ) : !categories ? (
                <div className="mt-6 h-48 animate-pulse rounded-xl bg-line" aria-hidden="true" />
            ) : (
                <ul className="mt-6 divide-y divide-line border-y border-line">
                    {categories.map((c) => (
                        <li key={c.slug} className="py-3">
                            {editing?.slug === c.slug ? (
                                <form onSubmit={rename} className="flex gap-2">
                                    <input
                                        value={editing.name}
                                        onChange={(e) => setEditing({ slug: c.slug, name: e.target.value })}
                                        aria-label={`Numele nou pentru ${c.name}`}
                                        className={inputClass}
                                        maxLength={40}
                                        autoFocus
                                        required
                                    />
                                    <button type="submit" disabled={busy} className="shrink-0 rounded-md px-3 text-sm font-medium hover:bg-line/50">
                                        Salvează
                                    </button>
                                    <button type="button" onClick={() => setEditing(null)} className="shrink-0 rounded-md px-3 text-sm text-muted hover:bg-line/50">
                                        Renunță
                                    </button>
                                </form>
                            ) : (
                                <div className="flex items-center gap-3">
                                    <div className="min-w-0 flex-1">
                                        <p className="font-medium">{c.name}</p>
                                        <p className="text-xs text-muted">
                                            /category/{c.slug} · {c.productCount} produse
                                        </p>
                                    </div>
                                    <button type="button" onClick={() => setEditing({ slug: c.slug, name: c.name })} className="rounded-md px-2 py-1 text-sm font-medium hover:bg-line/50">
                                        Redenumește
                                    </button>
                                    <button
                                        type="button"
                                        disabled={busy || c.productCount > 0}
                                        title={c.productCount > 0 ? 'Categoria mai are produse' : undefined}
                                        onClick={() => window.confirm(`Ștergi categoria „${c.name}”?`) && run(() => deleteCategory(c.slug))}
                                        className="rounded-md px-2 py-1 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:text-muted disabled:hover:bg-transparent"
                                    >
                                        Șterge
                                    </button>
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            <p className="mt-3 text-xs text-muted">O categorie se poate șterge doar când nu mai are produse.</p>
        </div>
    );
}
