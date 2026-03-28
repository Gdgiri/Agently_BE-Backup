
import { eventBus, SystemEvents } from '../events/eventBus';
import prisma from '../config/database';
import { MetaService } from '../integrations/MetaService';

export class NotificationService {
    constructor() {
        this.init();
    }

    private init() {
        eventBus.on(SystemEvents.ORDER_CREATED, (data: { tenantId: string; payload: any }) => this.handleOrderNotification(data));
        console.log('  ✓ NotificationService (ORDER_CREATED)');
    }

    private async handleOrderNotification({ tenantId, payload }: { tenantId: string; payload: any }) {
        try {
            const { orderId, contactId, totalAmount } = payload;
            
            // 1. Fetch Tenant & Meta Tokens
            const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
            if (!tenant?.accessToken || !tenant?.phoneNumberId) return;

            // 2. Fetch Contact & Order Info
            const contact = await prisma.contact.findUnique({ where: { id: contactId } });
            const order = await prisma.order.findUnique({ 
                where: { id: orderId },
                include: { items: true }
            });

            if (!contact || !order) return;

            // 3. Find recipients: Assigned Staff OR All Active Admin Staff
            let recipients = await prisma.staff.findMany({
                where: {
                    tenantId,
                    isActive: true,
                    OR: [
                        { id: contact.assignedStaffId || 'non-existent' },
                        { role: 'ADMIN' },
                        { role: 'MANAGER' }
                    ]
                }
            });

            // If no specific staff found, fallback to ALL active staff
            if (recipients.length === 0) {
                recipients = await prisma.staff.findMany({
                    where: { tenantId, isActive: true }
                });
            }

            if (recipients.length === 0) {
                console.log(`[NotificationService] No active staff found to notify for tenant ${tenantId}`);
                return;
            }

            // 4. Send WhatsApp Notification to each staff
            const meta = new MetaService(tenant.accessToken, tenant.phoneNumberId);
            const itemsList = order.items.map(i => `- ${i.productName} (x${i.quantity})`).join('\n');
            const message = `🛍️ *New Order Received!*\n\n` +
                          `Customer: *${contact.name || 'Friend'}*\n` +
                          `Amount: *${tenant.currency} ${totalAmount}*\n` +
                          `Items:\n${itemsList}\n\n` +
                          `_Please check the dashboard for details._`;

            for (const staff of recipients) {
                if (staff.phoneNumber) {
                    try {
                        await meta.sendMessage(staff.phoneNumber, message);
                        console.log(`[NotificationService] Notified staff ${staff.name} at ${staff.phoneNumber}`);
                    } catch (err: any) {
                        console.error(`[NotificationService] Failed to notify ${staff.name}:`, err.message);
                    }
                }
            }

        } catch (error: any) {
            console.error('[NotificationService] Error handling order notification:', error.message);
        }
    }
}

export const notificationService = new NotificationService();
