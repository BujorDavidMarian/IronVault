import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Stripe from 'stripe';
import { createApp } from './app.js';
import { createFileStore } from './store.js';

const { PORT = '5000', CLIENT_URL = 'http://localhost:5173', STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET } = process.env;

if (!STRIPE_SECRET_KEY?.startsWith('sk_test_') && !STRIPE_SECRET_KEY?.startsWith('rk_test_')) {
    console.error('STRIPE_SECRET_KEY must be a TEST key (sk_test_…) in the .env at the repo root.');
    process.exit(1);
}
if (!STRIPE_WEBHOOK_SECRET?.startsWith('whsec_')) {
    console.error('STRIPE_WEBHOOK_SECRET is missing: copy the whsec_… printed by `stripe listen` into .env.');
    process.exit(1);
}

const app = createApp({
    stripe: new Stripe(STRIPE_SECRET_KEY),
    webhookSecret: STRIPE_WEBHOOK_SECRET,
    clientUrl: CLIENT_URL,
    store: createFileStore(join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'payments.json')),
});

app.listen(Number(PORT), () => {
    console.log(`IronVault payments server on http://localhost:${PORT} (Stripe test mode)`);
    console.log(`Webhooks: stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.expired,payment_intent.payment_failed --forward-to localhost:${PORT}/api/webhook/stripe`);
});
