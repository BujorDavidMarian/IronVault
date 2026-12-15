import type { UserRole } from '../types';

// Who is calling the mock backend. The real backend reads this from the verified session/JWT;
// here it comes from the stored login, and the ROLE is looked up in the users table rather than
// trusted from the login data, just like a server would do.

const AUTH_STORAGE_KEY = 'ironvault_auth_v1';
const USERS_STORAGE_KEY = 'ironvault_users_db_v1';

export type SessionUser = { id: string; role: UserRole };

export class HttpError extends Error {
    status: number;
    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

export function getSessionUser(): SessionUser | null {
    try {
        const auth = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) ?? 'null');
        const id = auth?.user?.id;
        if (typeof id !== 'string') return null;
        const users = JSON.parse(localStorage.getItem(USERS_STORAGE_KEY) ?? '[]');
        const stored = Array.isArray(users) ? users.find((u: { id?: string }) => u.id === id) : undefined;
        if (!stored) return null;
        return { id, role: stored.role === 'admin' ? 'admin' : 'customer' };
    } catch {
        return null;
    }
}

// 401 when nobody is logged in.
export function requireUser(): SessionUser {
    const user = getSessionUser();
    if (!user) throw new HttpError(401, 'Trebuie să fii autentificat.');
    return user;
}

// 403 for customers: every admin operation starts with this.
export function requireAdmin(): SessionUser {
    const user = requireUser();
    if (user.role !== 'admin') throw new HttpError(403, 'Acces interzis: doar pentru administratori.');
    return user;
}
