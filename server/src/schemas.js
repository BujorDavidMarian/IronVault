import { z } from 'zod';

// A10: every request body is checked against a schema before it is used.
// .strict() rejects unknown fields, so nothing unexpected sneaks into the logic.

export const orderId = z.string().regex(/^IV-[A-Z0-9]{1,12}$/, 'Comandă invalidă.');
const orderToken = z.string().min(20).max(64);

export const checkoutSessionBody = z
    .object({
        order: z
            .object({
                id: orderId,
                items: z
                    .array(
                        z
                            .object({
                                productId: z.number().int().positive(),
                                quantity: z.number().int().min(1).max(99),
                            })
                            .strict(),
                    )
                    .min(1, 'Comanda nu are produse.')
                    .max(50),
                shippingMethod: z.enum(['standard', 'express']),
                customerEmail: z.string().email().max(254).optional(),
            })
            .strict(),
        orderToken: orderToken.optional(),
    })
    .strict();

export const orderActionBody = z.object({ orderId, orderToken }).strict();

// Express middleware: replaces req.body with the parsed value, or answers 400.
export function validate(schema) {
    return (req, res, next) => {
        const result = schema.safeParse(req.body);
        if (!result.success) {
            const issue = result.error.issues[0];
            return res.status(400).json({ message: issue?.message ?? 'Date invalide.', field: issue?.path.join('.') });
        }
        req.body = result.data;
        next();
    };
}
