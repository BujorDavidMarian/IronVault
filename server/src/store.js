import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Payment records per order. Temporary until the PostgreSQL schema exists: then these become
// Prisma calls, which send parameterized queries (A10), so no SQL is ever built from strings.

function createStore(load, save) {
    let state = load();
    return {
        getPayment(orderId) {
            return state.payments[orderId] ?? null;
        },
        setPayment(orderId, change) {
            state.payments[orderId] = { ...(state.payments[orderId] ?? { orderId }), ...change };
            save(state);
            return state.payments[orderId];
        },
        // Stripe delivers events "at least once": remember the last ones to handle each only once.
        alreadyProcessed(eventId) {
            return state.processedEvents.includes(eventId);
        },
        markProcessed(eventId) {
            state.processedEvents = [eventId, ...state.processedEvents].slice(0, 500);
            save(state);
        },
    };
}

const empty = () => ({ payments: {}, processedEvents: [] });

// server/data/payments.json (git-ignored)
export function createFileStore(file) {
    return createStore(
        () => {
            try {
                return JSON.parse(readFileSync(file, 'utf8'));
            } catch {
                return empty();
            }
        },
        (state) => {
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, JSON.stringify(state, null, 2));
        },
    );
}

// For tests: nothing touches the disk.
export function createMemoryStore() {
    return createStore(empty, () => undefined);
}
