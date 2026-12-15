export type Category = {
    slug: string;          // "free-weights": used in addresses
    name: string;          // "Free Weights": shown to people
    productCount: number;
};

export type Product = {
    id: number;
    slug: string;
    name: string;
    categorySlug: string;
    priceCents: number;    // 34900 = 349,00 RON
    stock: number;
    highlight: string;     // the key spec shown big on the card: "20 kg", "7 mm"
    description: string;
    specs: Record<string, string>;
    imageUrl?: string;     // the ? means "optional"
};

export type ProductQuery = {
    category?: string;
    q?: string;
    page?: number;
    pageSize?: number;
};

export type Paged<T> = {
    items: T[];
    page: number;
    totalPages: number;
    totalItems: number;
};

export type CartItem = {
    productId: number;
    slug: string;
    name: string;
    priceCents: number;
    stock: number;
    highlight: string;
    categorySlug: string;
    quantity: number;
};

export type Cart = {
    items: CartItem[];
    itemCount: number;
    subtotalCents: number;
};

export type DeliveryAddress = {
    id: string;
    fullName: string;
    phone: string;
    street: string;
    city: string;
    county: string;     // Județ (e.g., Cluj, București, Timiș)
    postalCode: string;
    isDefault: boolean;
};

export type User = {
    id: string;
    email: string;
    name: string;
    addresses: DeliveryAddress[];
    createdAt: string;
    role?: UserRole;   // missing = customer
};

export type UserRole = 'customer' | 'admin';

export type AuthResponse = {
    user: User;
    token: string;
};

export type OrderStatus = 'unpaid' | 'paid' | 'shipped' | 'delivered' | 'cancelled';

export type OrderItem = {
    productId: number;
    slug: string;
    name: string;
    highlight: string;
    categorySlug: string;
    priceCents: number;
    quantity: number;
};

export type Order = {
    id: string;
    userId: string;
    createdAt: string;
    status: OrderStatus;
    items: OrderItem[];
    address: Omit<DeliveryAddress, 'id' | 'isDefault'>;
    shippingMethod: ShippingMethodId;
    subtotalCents: number;
    shippingCents: number;
    totalCents: number;
    payment?: OrderPayment;
    stockDeducted?: boolean;   // true while this order holds units taken from stock (A7)
    cancelledAt?: string;
    cancelReason?: string;
    shippedAt?: string;
    deliveredAt?: string;
};

export type ShippingMethodId = 'standard' | 'express';

export type ShippingMethod = {
    id: ShippingMethodId;
    name: string;
    eta: string;
    costCents: number;
};

// What we know about the payment of an order. Filled in by the Stripe webhook, never by the browser.
export type OrderPayment = {
    provider: 'stripe';
    sessionId?: string;        // cs_test_… : the last Checkout Session opened for this order
    paymentIntentId?: string;  // pi_… : set once Stripe confirms the payment
    paidAt?: string;
    lastError?: string;        // the reason of the last failed attempt, e.g. "Card refuzat"
    refundId?: string;         // re_… : money sent back after a cancel or a stock shortage
    refundedAt?: string;
    orderToken?: string;       // A10: secret from the payments server, sent back to prove ownership
};
