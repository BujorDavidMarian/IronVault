// Stripe signs every webhook with HMAC-SHA256 of `${timestamp}.${rawBody}` and sends
// the result in the `Stripe-Signature` header: "t=1700000000,v1=5257a869e7…".
// This is the same scheme, so the mock webhook is verified exactly like the real one.

// Only for the mock. The real secret comes from `stripe listen` and lives in the backend's .env.
export const MOCK_WEBHOOK_SECRET = 'whsec_ironvault_mock_sandbox';

// Reject events older than 5 minutes, so a captured request can't be replayed later.
export const SIGNATURE_TOLERANCE_SECONDS = 300;

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
    );
    const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
    return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Compares every character, so the time taken doesn't reveal how much of a guess was right.
function constantTimeEqual(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

export async function signPayload(rawBody: string, secret: string, timestamp = Math.floor(Date.now() / 1000)) {
    const v1 = await hmacSha256Hex(secret, `${timestamp}.${rawBody}`);
    return `t=${timestamp},v1=${v1}`;
}

export type SignatureCheck = { valid: true } | { valid: false; reason: string };

export async function verifySignature(
    rawBody: string,
    header: string | null,
    secret: string,
    now = Math.floor(Date.now() / 1000),
): Promise<SignatureCheck> {
    if (!header) return { valid: false, reason: 'Missing Stripe-Signature header' };

    const parts = header.split(',').map((part) => part.split('='));
    const timestamp = Number(parts.find(([k]) => k === 't')?.[1]);
    const signatures = parts.filter(([k]) => k === 'v1').map(([, v]) => v);

    if (!Number.isFinite(timestamp) || signatures.length === 0) {
        return { valid: false, reason: 'Malformed Stripe-Signature header' };
    }
    if (Math.abs(now - timestamp) > SIGNATURE_TOLERANCE_SECONDS) {
        return { valid: false, reason: 'Timestamp outside the tolerance zone' };
    }

    const expected = await hmacSha256Hex(secret, `${timestamp}.${rawBody}`);
    return signatures.some((sig) => constantTimeEqual(sig, expected))
        ? { valid: true }
        : { valid: false, reason: 'No signature matches the payload' };
}
