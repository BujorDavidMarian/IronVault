import { NavLink, Navigate, Outlet } from 'react-router';
import { useAuth } from '../../hooks/useAuth';
import NotFoundPage from '../NotFoundPage';

function tabClass({ isActive }: { isActive: boolean }) {
    return `shrink-0 border-b-2 py-3 text-sm font-medium transition-colors ${
        isActive ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink'
    }`;
}

// A9: shell of the admin panel. Only users with the admin role get past it.
// (This only hides the pages; the server must check the role on every /api/admin call — A10.)
export default function AdminLayout() {
    const { user, isLoading } = useAuth();

    if (isLoading) return <div className="h-64 animate-pulse rounded-xl bg-line" aria-hidden="true" />;
    if (!user) return <Navigate to="/login?next=/admin" replace />;
    // A customer sees the same page as for an address that doesn't exist.
    if (user.role !== 'admin') return <NotFoundPage />;

    return (
        <div>
            <div className="flex items-baseline justify-between gap-4">
                <h1 className="font-display text-3xl font-bold uppercase sm:text-4xl">Administrare</h1>
                <span className="truncate text-sm text-muted">{user.email}</span>
            </div>
            <nav aria-label="Secțiuni administrare" className="no-scrollbar mt-4 flex gap-6 overflow-x-auto border-b border-line">
                <NavLink to="/admin" end className={tabClass}>
                    Produse
                </NavLink>
                <NavLink to="/admin/categories" className={tabClass}>
                    Categorii
                </NavLink>
                <NavLink to="/admin/orders" className={tabClass}>
                    Comenzi
                </NavLink>
            </nav>
            <div className="mt-6">
                <Outlet />
            </div>
        </div>
    );
}
