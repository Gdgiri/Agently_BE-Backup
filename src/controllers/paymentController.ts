import { Request, Response } from 'express';
import crypto from 'crypto';
import prisma from '../config/database';
import { shopFlowService } from '../services/shopFlowService';
import { stripeService } from '../services/stripeService';

export class PaymentController {
    /**
     * Handle Razorpay Webhook notifications.
     */
    async handleWebhook(req: Request, res: Response) {
        const signature = req.headers['x-razorpay-signature'] as string;
        const secret = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET || '';

        // 1. Verify Webhook Signature
        const hmac = crypto.createHmac('sha256', secret);
        hmac.update(JSON.stringify(req.body));
        const expectedSignature = hmac.digest('hex');

        if (signature !== expectedSignature) {
            console.warn('[PaymentController] Webhook Signature mismatch. Check RAZORPAY_WEBHOOK_SECRET.');
            // return res.status(400).send('Invalid signature');
        }

        console.log('[PaymentController] Webhook received:', req.body.event);

        if (req.body.event === 'payment_link.paid') {
            const payload = req.body.payload.payment_link.entity;
            const linkId = payload.id;

            // 2. Find internal payment record
            const payment = await (prisma as any).payment.findUnique({
                where: { paymentLinkId: linkId },
                include: { contact: true }
            });

            if (!payment || payment.status === 'PAID') {
                return res.json({ status: 'ok', already_processed: true });
            }

            // 3. Update payment status
            await (prisma as any).payment.update({
                where: { id: payment.id },
                data: { status: 'PAID' }
            });

            // 4. Complete the booking/order logic
            const metadata = payment.metadata as any;
            if (metadata) {
                console.log(`[PaymentController] Completing booking for ${payment.contactId} -> ${metadata.productId}`);
                await shopFlowService.completeBookingAfterPayment(
                    payment.tenantId,
                    payment.contactId,
                    metadata.productId,
                    metadata
                );
            }
        }

        res.json({ status: 'ok' });
    }

    /**
     * Handle Stripe Webhook notifications.
     */
    async stripeWebhook(req: Request, res: Response) {
        const sig = req.headers['stripe-signature'] as string;
        const tenantId = req.params.tenantId; // Pattern: /api/v1/payment/stripe/webhook/:tenantId

        try {
            const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
            const webhookSecret = (tenant as any)?.stripeWebhookSecret || process.env.STRIPE_WEBHOOK_SECRET;

            if (!webhookSecret) {
                console.error('[PaymentController] Stripe Webhook Secret missing for tenant:', tenantId);
                return res.status(400).send('Webhook Secret missing');
            }

            const event = stripeService.constructEvent(req.body, sig, webhookSecret);

            console.log('[PaymentController] Stripe Webhook Event:', event.type);

            if (event.type === 'checkout.session.completed') {
                const session = event.data.object as any;
                const paymentId = session.client_reference_id;

                // 1. Find internal payment record
                const payment = await (prisma as any).payment.findUnique({
                    where: { id: paymentId },
                    include: { contact: true }
                });

                if (!payment || payment.status === 'PAID') {
                    return res.json({ status: 'ok', already_processed: true });
                }

                // 2. Update payment status
                await (prisma as any).payment.update({
                    where: { id: payment.id },
                    data: { status: 'PAID' }
                });

                // 3. Complete booking logic
                const metadata = payment.metadata as any;
                if (metadata) {
                    console.log(`[PaymentController] Stripe: Completing booking for ${payment.contactId}`);
                    await shopFlowService.completeBookingAfterPayment(
                        payment.tenantId,
                        payment.contactId,
                        metadata.productId,
                        metadata
                    );
                }
            }

            res.json({ received: true });
        } catch (err: any) {
            console.error('[PaymentController] Stripe Webhook Error:', err.message);
            res.status(400).send(`Webhook Error: ${err.message}`);
        }
    }

    /**
     * Optional: Handle Razorpay Callback (Forwarding from user's browser)
     */
    async handleCallback(req: Request, res: Response) {
        const { paymentId } = req.query;
        // User is redirected here after payment. We can show a success page.
        res.send('<h1>Payment Success!</h1><p>You can close this window now. We have received your booking.</p>');
    }
}

export const paymentController = new PaymentController();
