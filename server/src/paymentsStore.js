import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Payment records per order, kept in server/data/payments.json (git-ignored).
// Temporary: once the PostgreSQL schema exists, this becomes the Order/Payment tables.

const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'payments.json');

function load() {
    try {
        return JSON.parse(readFileSync(FILE, 'utf8'));
    } catch {
        return { payments: {}, processedEvents: [] };
    }
}

let state = load();

function save() {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, JSON.stringify(state, null, 2));
}

export function getPayment(orderId) {
    return state.payments[orderId] ?? null;
}

export function setPayment(orderId, change) {
    state.payments[orderId] = { ...(state.payments[orderId] ?? { orderId }), ...change };
    save();
    return state.payments[orderId];
}

// Stripe delivers events "at least once": remember the last ones to handle each only once.
export function alreadyProcessed(eventId) {
    return state.processedEvents.includes(eventId);
}

export function markProcessed(eventId) {
    state.processedEvents = [eventId, ...state.processedEvents].slice(0, 500);
    save();
}
