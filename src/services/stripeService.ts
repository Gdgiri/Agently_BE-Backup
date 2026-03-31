import Stripe from 'stripe';
import prisma from '../config/database';

export class StripeService {
    private stripe: Stripe;

    constructor() {
        this.stripe = new Stripe(process.env.STRIPE_SECRET_KEY || '', {
            apiVersion: '2025-01-27' as any,
        });
    }

    /**
     * Create a Stripe Payment Link for a booking advance.
     */
    async createBookingPaymentLink(tenantId: string, contactId: string, amount: number, metadata: any) {
        try {
            const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
            const contact = await prisma.contact.findUnique({ where: { id: contactId } });

            if (!tenant || !contact) {
                throw new Error('Tenant or Contact not found');
            }

            // 1. Create the record in our DB first
            const payment = await (prisma as any).payment.create({
                data: {
                    tenantId,
                    contactId,
                    amount: amount,
                    currency: (tenant.currency || 'USD').toUpperCase(),
                    status: 'PENDING',
                    metadata: metadata
                }
            });

            // 2. We use Stripe Checkout Session as it converts better for mobile
            const session = await this.stripe.checkout.sessions.create({
                payment_method_types: ['card'],
                line_items: [
                    {
                        price_data: {
                            currency: (tenant.currency || 'USD').toLowerCase(),
                            product_data: {
                                name: `Advance for ${metadata.productTitle || 'Booking'}`,
                                description: `Booking for ${contact.name}`,
                            },
                            unit_amount: Math.round(amount * 100), // In cents
                        },
                        quantity: 1,
                    },
                ],
                mode: 'payment',
                success_url: `${process.env.BASE_URL}/api/v1/payment/callback?paymentId=${payment.id}&session_id={CHECKOUT_SESSION_ID}`,
                cancel_url: `${process.env.BASE_URL}/api/v1/payment/callback?paymentId=${payment.id}&status=cancelled`,
                client_reference_id: payment.id,
                customer_email: contact.email || undefined,
            });

            // 3. Update our payment record with the Stripe session ID
            await (prisma as any).payment.update({
                where: { id: payment.id },
                data: { paymentLinkId: session.id }
            });

            return session;
        } catch (error: any) {
            console.error('[StripeService] Error creating checkout session:', error);
            throw error;
        }
    }

    /**
     * Construct Stripe Webhook Event
     */
    constructEvent(payload: string | Buffer, sig: string, secret: string) {
        return this.stripe.webhooks.constructEvent(payload, sig, secret);
    }
}

export const stripeService = new StripeService();
