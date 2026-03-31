import Razorpay from 'razorpay';
import prisma from '../config/database';

export class PaymentService {
    private razorpay: Razorpay;

    constructor() {
        this.razorpay = new Razorpay({
            key_id: process.env.RAZORPAY_KEY_ID || '',
            key_secret: process.env.RAZORPAY_KEY_SECRET || '',
        });
    }

    /**
     * Create a Razorpay Payment Link for a booking advance.
     */
    async createBookingPaymentLink(tenantId: string, contactId: string, amount: number, metadata: any) {
        try {
            const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
            const contact = await prisma.contact.findUnique({ where: { id: contactId } });

            if (!tenant || !contact) {
                throw new Error('Tenant or Contact not found');
            }

            // Create the record in our DB first
            const payment = await (prisma as any).payment.create({
                data: {
                    tenantId,
                    contactId,
                    amount: amount,
                    currency: tenant.currency || 'INR',
                    status: 'PENDING',
                    metadata: metadata
                }
            });

            // Create Payment Link in Razorpay
            const response = await this.razorpay.paymentLink.create({
                amount: Math.round(amount * 100),
                currency: tenant.currency || 'INR',
                accept_partial: false,
                description: `Advance for ${metadata.productTitle || 'Booking'}`,
                customer: {
                    name: contact.name || 'Customer',
                    contact: contact.phoneNumber || undefined,
                    email: contact.email || undefined
                },
                notify: { sms: true, email: true },
                reminder_enable: true,
                notes: {
                    paymentId: payment.id,
                    tenantId: tenantId,
                    contactId: contactId,
                    provider: 'razorpay'
                },
                callback_url: `${process.env.BASE_URL}/api/v1/payment/callback?paymentId=${payment.id}`,
                callback_method: 'get'
            });

            // Update our payment record with the link ID
            await (prisma as any).payment.update({
                where: { id: payment.id },
                data: { paymentLinkId: response.id }
            });

            return response;
        } catch (error: any) {
            console.error('[PaymentService] Error creating Razorpay link:', error);
            throw error;
        }
    }
}

export const paymentService = new PaymentService();
