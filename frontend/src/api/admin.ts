import type { Category, Order, OrderStatus, Product } from '../types';
import { readCategories, readProducts, slugify, writeCategories, writeProducts, type StoredProduct } from '../mocks/catalogDb';
import { currentStock, liveProducts, setStock, withStockLock } from '../mocks/inventory';
import { readOrders, updateOrder } from '../mocks/ordersDb';
import { getCategories } from './products';
import { requireAdmin } from '../mocks/session';
import { checkImageUrl } from '../lib/validation';

// A9: what the admin panel can do. With the real backend every call goes to /api/admin/…,
// which must check the admin role on the server (A10): hiding the pages is not protection.

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';
const API_URL = import.meta.env.VITE_API_URL ?? '';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function adminApi<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const res = await fetch(`${API_URL}/api/admin${path}`, {
        method,
        credentials: 'include',
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || `Request failed: ${res.status}`);
    return data as T;
}

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

export type ProductInput = {
    name: string;
    categorySlug: string;
    priceCents: number;
    stock: number;
    highlight: string;
    description: string;
    specs: Record<string, string>;
    imageUrl?: string;
};

export async function listAdminProducts(): Promise<Product[]> {
    if (!USE_MOCK) return adminApi<Product[]>('/products');
    requireAdmin();
    await wait(150);
    return liveProducts().sort((a, b) => a.name.localeCompare(b.name, 'ro'));
}

export async function getAdminProduct(id: number): Promise<Product | null> {
    if (!USE_MOCK) return adminApi<Product>(`/products/${id}`).catch(() => null);
    requireAdmin();
    await wait(100);
    return liveProducts().find((p) => p.id === id) ?? null;
}

// The same checks the server will run: never trust a form just because the browser validated it.
function validateProduct(input: ProductInput): string | null {
    if (input.name.trim().length < 3) return 'Numele trebuie să aibă cel puțin 3 caractere.';
    if (input.name.trim().length > 120) return 'Numele este prea lung (maxim 120 de caractere).';
    if (!readCategories().some((c) => c.slug === input.categorySlug)) return 'Alege o categorie.';
    if (!Number.isInteger(input.priceCents) || input.priceCents <= 0) return 'Prețul trebuie să fie mai mare decât 0.';
    if (input.priceCents > 10_000_000) return 'Prețul este prea mare.';
    if (!Number.isInteger(input.stock) || input.stock < 0 || input.stock > 100_000) return 'Stocul trebuie să fie un număr întreg între 0 și 100.000.';
    if (!input.highlight.trim()) return 'Completează specificația afișată pe card (ex. „20 kg”).';
    if (input.highlight.trim().length > 16) return 'Specificația de pe card are maxim 16 caractere.';
    if (!input.description.trim()) return 'Adaugă o descriere.';
    if (input.description.length > 2000) return 'Descrierea este prea lungă (maxim 2000 de caractere).';
    if (Object.keys(input.specs).length > 20) return 'Maxim 20 de specificații.';
    if (Object.entries(input.specs).some(([k, v]) => k.length > 40 || v.length > 120)) return 'O specificație este prea lungă.';
    const imageError = checkImageUrl(input.imageUrl);
    if (imageError) return imageError;
    return null;
}

export async function saveProduct(input: ProductInput, id?: number): Promise<Product> {
    if (!USE_MOCK) return adminApi<Product>(id ? `/products/${id}` : '/products', id ? 'PUT' : 'POST', input);

    requireAdmin();
    await wait(250);
    const invalid = validateProduct(input);
    if (invalid) throw new Error(invalid);

    const products = readProducts();
    const slug = slugify(input.name);
    if (products.some((p) => p.slug === slug && p.id !== id)) {
        throw new Error('Există deja un produs cu acest nume.');
    }

    const specs = Object.fromEntries(
        Object.entries(input.specs)
            .map(([k, v]) => [k.trim(), v.trim()])
            .filter(([k, v]) => k && v),
    );

    const row: StoredProduct = {
        id: id ?? Math.max(0, ...products.map((p) => p.id)) + 1,
        slug,
        name: input.name.trim(),
        categorySlug: input.categorySlug,
        priceCents: input.priceCents,
        highlight: input.highlight.trim(),
        description: input.description.trim(),
        specs,
        ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
    };

    if (id !== undefined && !products.some((p) => p.id === id)) throw new Error('Produsul nu mai există.');
    writeProducts(id === undefined ? [...products, row] : products.map((p) => (p.id === id ? row : p)));

    // Stock goes through the same lock as payments, so an admin edit can't cross a sale.
    await withStockLock(() => setStock(row.id, input.stock));
    return { ...row, stock: currentStock(row.id) };
}

export async function deleteProduct(id: number): Promise<void> {
    if (!USE_MOCK) {
        await adminApi(`/products/${id}`, 'DELETE');
        return;
    }
    requireAdmin();
    await wait(200);
    // Past orders keep their own copy of name and price, so they stay readable.
    writeProducts(readProducts().filter((p) => p.id !== id));
}

// Shrinks a photo to at most 1000 px and JPEG, so it fits in storage (and loads fast).
export function prepareProductImage(file: File): Promise<string> {
    if (!file.type.startsWith('image/')) return Promise.reject(new Error('Fișierul trebuie să fie o imagine.'));
    if (file.size > 8 * 1024 * 1024) return Promise.reject(new Error('Imaginea este prea mare (maxim 8 MB).'));

    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            const scale = Math.min(1, 1000 / Math.max(img.width, img.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(img.width * scale);
            canvas.height = Math.round(img.height * scale);
            const ctx = canvas.getContext('2d');
            if (!ctx) return reject(new Error('Imaginea nu a putut fi procesată.'));
            ctx.fillStyle = '#ffffff'; // transparent PNGs get a white background in JPEG
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            URL.revokeObjectURL(url);
            resolve(canvas.toDataURL('image/jpeg', 0.82));
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Imaginea nu a putut fi citită.'));
        };
        img.src = url;
    });
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export async function listAdminCategories(): Promise<Category[]> {
    if (!USE_MOCK) return adminApi<Category[]>('/categories');
    requireAdmin();
    return getCategories();
}

// Creates a category, or renames one. The slug (used in addresses) never changes.
export async function saveCategory(name: string, slug?: string): Promise<void> {
    if (!USE_MOCK) {
        await adminApi(slug ? `/categories/${slug}` : '/categories', slug ? 'PUT' : 'POST', { name });
        return;
    }
    requireAdmin();
    await wait(150);
    const clean = name.trim();
    if (clean.length < 2 || clean.length > 40) throw new Error('Numele categoriei trebuie să aibă între 2 și 40 de caractere.');

    const categories = readCategories();
    if (categories.some((c) => c.name.toLowerCase() === clean.toLowerCase() && c.slug !== slug)) {
        throw new Error('Există deja o categorie cu acest nume.');
    }
    if (slug) {
        writeCategories(categories.map((c) => (c.slug === slug ? { ...c, name: clean } : c)));
        return;
    }
    const newSlug = slugify(clean);
    if (!newSlug || categories.some((c) => c.slug === newSlug)) throw new Error('Alege un alt nume pentru categorie.');
    writeCategories([...categories, { slug: newSlug, name: clean }]);
}

export async function deleteCategory(slug: string): Promise<void> {
    if (!USE_MOCK) {
        await adminApi(`/categories/${slug}`, 'DELETE');
        return;
    }
    requireAdmin();
    await wait(150);
    if (readProducts().some((p) => p.categorySlug === slug)) {
        throw new Error('Categoria mai are produse. Mută-le sau șterge-le întâi.');
    }
    writeCategories(readCategories().filter((c) => c.slug !== slug));
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

// The order pipeline: Unpaid → Paid (Stripe webhook) → Shipped → Delivered; cancel before shipping.
export const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
    paid: 'shipped',
    shipped: 'delivered',
};

export async function listAllOrders(): Promise<Order[]> {
    if (!USE_MOCK) return adminApi<Order[]>('/orders');
    requireAdmin();
    await wait(200);
    return readOrders().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function advanceOrderStatus(id: string, expected: OrderStatus): Promise<Order> {
    if (!USE_MOCK) return adminApi<Order>(`/orders/${id}/status`, 'PATCH', { from: expected });

    requireAdmin();
    await wait(200);
    const next = NEXT_STATUS[expected];
    if (!next) throw new Error('Această comandă nu poate avansa.');
    let changed = false;
    const order = updateOrder(id, (o) => {
        // Only move it if nobody changed it meanwhile (e.g. the customer cancelled it).
        if (o.status !== expected) return o;
        changed = true;
        return { ...o, status: next, ...(next === 'shipped' ? { shippedAt: new Date().toISOString() } : { deliveredAt: new Date().toISOString() }) };
    });
    if (!order) throw new Error('Comanda nu există.');
    if (!changed) throw new Error('Comanda a fost modificată între timp. Reîncarcă lista.');
    return order;
}
