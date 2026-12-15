import type { Product } from '../types';
import { mockProducts } from './data';
import { readProducts } from './catalogDb';

// The "stock column" of the mock backend (A7). Seeded from mocks/data.ts, then changed only
// by paid orders (decrement) and cancelled orders (restore).
//
// The real backend does the same inside one PostgreSQL transaction:
//   SELECT stock FROM "Product" WHERE id = ANY($1) FOR UPDATE;   -- lock the rows
//   -- check stock >= quantity for every line, else ROLLBACK
//   UPDATE "Product" SET stock = stock - $qty WHERE id = $id;
// Here the row lock is a Web Lock: one exclusive lock shared by every tab of the store,
// so two tabs paying for the last barbell at once still run one after the other.

const STOCK_KEY = 'ironvault_stock_v1';
const LOCK_NAME = 'ironvault-stock';

export type StockLine = { productId: number; quantity: number; name?: string };
export type Shortage = { productId: number; name?: string; requested: number; available: number };
export type StockChange = { ok: true } | { ok: false; shortages: Shortage[] };

function seedStock(): Record<number, number> {
    return Object.fromEntries(mockProducts.map((p) => [p.id, p.stock]));
}

function readStock(): Record<number, number> {
    try {
        const raw = localStorage.getItem(STOCK_KEY);
        if (raw) return { ...seedStock(), ...JSON.parse(raw) };
    } catch {
        // fall through to the seed
    }
    return seedStock();
}

function writeStock(stock: Record<number, number>) {
    localStorage.setItem(STOCK_KEY, JSON.stringify(stock));
}

export function currentStock(productId: number): number {
    return readStock()[productId] ?? 0;
}

// The catalog keeps names and prices in mocks/data.ts; only the stock comes from here.
export function withLiveStock(product: Omit<Product, 'stock'>): Product {
    return { ...product, stock: currentStock(product.id) };
}

export function liveProducts(): Product[] {
    const stock = readStock();
    return readProducts().map((p) => ({ ...p, stock: stock[p.id] ?? 0 }));
}

// Fallback for browsers without the Web Locks API: a queue, so callers in this tab still take turns.
let queue: Promise<unknown> = Promise.resolve();

// Runs `work` while holding the exclusive stock lock. Everything that reads stock and then
// writes it (decrement, restore, the order status change that goes with them) belongs inside.
export function withStockLock<T>(work: () => T | Promise<T>): Promise<T> {
    if (typeof navigator !== 'undefined' && navigator.locks) {
        return navigator.locks.request(LOCK_NAME, { mode: 'exclusive' }, async () => work());
    }
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
}

// Lines for the same product are added up, so two lines can't each pass the check alone.
function totalsByProduct(lines: StockLine[]) {
    const totals = new Map<number, StockLine>();
    for (const line of lines) {
        const prev = totals.get(line.productId);
        totals.set(line.productId, { ...line, quantity: (prev?.quantity ?? 0) + line.quantity });
    }
    return [...totals.values()];
}

export function findShortages(lines: StockLine[]): Shortage[] {
    const stock = readStock();
    return totalsByProduct(lines)
        .filter((line) => (stock[line.productId] ?? 0) < line.quantity)
        .map((line) => ({
            productId: line.productId,
            name: line.name,
            requested: line.quantity,
            available: Math.max(0, stock[line.productId] ?? 0),
        }));
}

// All or nothing: if any line lacks stock, nothing is taken. Call only inside withStockLock.
export function decrementStock(lines: StockLine[]): StockChange {
    const shortages = findShortages(lines);
    if (shortages.length > 0) return { ok: false, shortages };

    const stock = readStock();
    for (const line of totalsByProduct(lines)) stock[line.productId] -= line.quantity;
    writeStock(stock);
    return { ok: true };
}

// A9: the admin sets the stock count directly (new delivery, inventory count). Call inside withStockLock.
export function setStock(productId: number, quantity: number) {
    const stock = readStock();
    stock[productId] = quantity;
    writeStock(stock);
}

// Puts the units of a cancelled order back on the shelf. Call only inside withStockLock.
export function restoreStock(lines: StockLine[]) {
    const stock = readStock();
    for (const line of totalsByProduct(lines)) stock[line.productId] = (stock[line.productId] ?? 0) + line.quantity;
    writeStock(stock);
}

export function describeShortages(shortages: Shortage[]): string {
    return shortages
        .map((s) => `${s.name ?? `produsul #${s.productId}`}: ${s.available === 0 ? 'epuizat' : `mai sunt doar ${s.available} buc.`}`)
        .join('; ');
}
