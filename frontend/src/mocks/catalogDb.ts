import type { Category, Product } from '../types';
import { mockCategories, mockProducts } from './data';

// The "products" and "categories" tables of the mock backend. Seeded from mocks/data.ts,
// then edited by the admin panel (A9). Stock is NOT stored here: it lives in inventory.ts,
// so only the locked stock code can change it.

const PRODUCTS_KEY = 'ironvault_products_v1';
const CATEGORIES_KEY = 'ironvault_categories_v1';

export type StoredCategory = Omit<Category, 'productCount'>;
export type StoredProduct = Omit<Product, 'stock'>;

function read<T>(key: string, seed: () => T[]): T[] {
    try {
        const raw = localStorage.getItem(key);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed;
        }
    } catch {
        // fall through to the seed
    }
    return seed();
}

function write<T>(key: string, rows: T[]) {
    try {
        localStorage.setItem(key, JSON.stringify(rows));
    } catch {
        // Photos are stored inline: a full storage means the image was too big.
        throw new Error('Spațiul de stocare al browserului este plin. Folosește o imagine mai mică.');
    }
}

export function readCategories(): StoredCategory[] {
    return read(CATEGORIES_KEY, () => mockCategories.map((c) => ({ ...c })));
}

export function writeCategories(categories: StoredCategory[]) {
    write(CATEGORIES_KEY, categories);
}

export function readProducts(): StoredProduct[] {
    return read(PRODUCTS_KEY, () => mockProducts.map(({ stock: _stock, ...p }) => p));
}

export function writeProducts(products: StoredProduct[]) {
    write(PRODUCTS_KEY, products);
}

// The stock the catalog started with, for products the stock table hasn't seen yet.
export function seedStockOf(productId: number): number {
    return mockProducts.find((p) => p.id === productId)?.stock ?? 0;
}

export function slugify(text: string) {
    return text
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
}
