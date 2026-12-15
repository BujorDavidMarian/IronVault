import { defineConfig } from 'vitest/config';

// A12: integration tests for the store logic (cart, totals, payments, stock, security).
// They run the mock backend in a simulated browser (jsdom), with the Stripe simulation.
export default defineConfig({
    test: {
        environment: 'jsdom',
        include: ['src/**/*.test.ts'],
        setupFiles: ['src/test/setup.ts'],
        env: { VITE_USE_MOCK: 'true', VITE_USE_REAL_STRIPE: 'false' },
        testTimeout: 15_000,
    },
});
