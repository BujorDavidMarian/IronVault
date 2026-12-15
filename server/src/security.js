import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import helmet from 'helmet';

// A10: the server's basic protections, in one place.

// Standard security headers: no MIME sniffing, no framing (clickjacking), strict referrer, etc.
// This server only returns JSON, so the strictest Content-Security-Policy fits.
export function securityHeaders() {
    return helmet({
        contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
        crossOriginResourcePolicy: { policy: 'same-site' },
    });
}

// CSRF protection for every request that changes something (OWASP: "verify origin with standard
// headers" + "custom request header"):
//  1. the browser's Origin header must be our store, so another site can't make the request;
//  2. the body must be JSON: a <form> on another site can't send that without a CORS preflight,
//     which cors() only answers for our store.
// The Stripe webhook is exempt: it comes from Stripe's servers and is checked by its signature.
export function csrfGuard(clientUrl) {
    const allowed = new URL(clientUrl).origin;
    return (req, res, next) => {
        if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();

        const source = req.get('origin') ?? originOf(req.get('referer'));
        if (source !== allowed) {
            return res.status(403).json({ message: 'Cerere refuzată: origine necunoscută.' });
        }
        if (!req.is('application/json')) {
            return res.status(415).json({ message: 'Cererea trebuie trimisă ca JSON.' });
        }
        next();
    };
}

function originOf(url) {
    try {
        return url ? new URL(url).origin : undefined;
    } catch {
        return undefined;
    }
}

// Simple fixed-window limiter per IP, so nobody can hammer Stripe through us.
export function rateLimit({ windowMs, max }) {
    const hits = new Map();
    return (req, res, next) => {
        const now = Date.now();
        const key = req.ip ?? 'unknown';
        const entry = hits.get(key);
        if (!entry || now - entry.start >= windowMs) {
            hits.set(key, { start: now, count: 1 });
            return next();
        }
        entry.count += 1;
        if (entry.count > max) {
            res.set('Retry-After', String(Math.ceil((entry.start + windowMs - now) / 1000)));
            return res.status(429).json({ message: 'Prea multe cereri. Încearcă din nou peste un minut.' });
        }
        next();
    };
}

// Until the backend has real user sessions, each order gets a secret token when its first payment
// starts. Only the browser holding it may see the payment, refund it or close its payment page.
// The server keeps only a SHA-256 hash, like a password.
export function newOrderToken() {
    return randomBytes(24).toString('base64url');
}

export function hashToken(token) {
    return createHash('sha256').update(token).digest('hex');
}

export function tokenMatches(token, expectedHash) {
    if (typeof token !== 'string' || typeof expectedHash !== 'string') return false;
    const a = Buffer.from(hashToken(token), 'hex');
    const b = Buffer.from(expectedHash, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
}
