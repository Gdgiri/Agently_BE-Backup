import { orderRepository } from '../repositories/orderRepository';
import { eventBus, SystemEvents } from '../events/eventBus';
import { chatService } from './chatService';
import { chatRepository } from '../repositories/chatRepository';
import prisma from '../config/database';

export class OrderService {
    async getAll(tenantId: string) {
        return orderRepository.findAll(tenantId);
    }

    async getById(id: string, tenantId: string) {
        return orderRepository.findById(id, tenantId);
    }

    async create(data: { contactId: string; tenantId: string; totalAmount: number; currency: string; items: any[] }) {
        const order = await orderRepository.create(data);

        // Emit event for flow engine + webhooks
        eventBus.emitSystemEvent(SystemEvents.ORDER_CREATED, data.tenantId, {
            orderId: order.id,
            contactId: data.contactId,
            totalAmount: data.totalAmount,
        });

        return order;
    }

    async updateStatus(id: string, status: string, tenantId: string) {
        // Fetch current to detect status change
        const current = await (prisma as any).order.findUnique({
            where: { id },
            select: { status: true }
        });

        const order = await orderRepository.updateStatus(id, status);

        // Emit for webhooks/flows
        eventBus.emitSystemEvent(SystemEvents.ORDER_UPDATED, tenantId, {
            orderId: id,
            status: status
        });

        // 🔔 NOTIFY ON STATUS CHANGE
        if (current && status.toUpperCase() !== current.status.toUpperCase()) {
            console.log(`[OrderService] 🔔 Status change detected (${current.status} -> ${status}). Triggering notifications.`);
            await this.notifyStatusChange(order);
        }

        return order;
    }

    private async notifyStatusChange(order: any) {
        try {
            const tenantId = order.tenantId;
            const contactId = order.contactId;

            // 1. Find the active conversation to determine the channel
            const conversation = await chatRepository.findOrCreateConversation(contactId, tenantId);
            const channel = conversation.channel || 'WHATSAPP';

            const newStatus = order.status.toUpperCase();
            const customerName = order.contact?.name || 'Friend';
            const totalAmount = order.totalAmount;

            // 📢 MESSAGE TO CUSTOMER (Multi-Channel Support)
            let customerMsg = `👋 Hi ${customerName}, your order for *${order.items?.[0]?.productName || 'items'}* (Total: ${totalAmount}) has been updated to: *${newStatus}*.`;
            if (newStatus === 'COMPLETED') customerMsg += `\n\nThank you for shopping with us! 🛍️`;
            if (newStatus === 'CANCELLED') customerMsg += `\n\nYour order has been cancelled. Please let us know if you have any questions.`;

            console.log(`[OrderService] 📲 Notifying Customer via ${channel} status ${newStatus}`);
            await chatService.sendMessage(conversation.id, customerMsg, 'TEXT', tenantId);

            // 👔 MESSAGE TO AGENT (Always WhatsApp)
            if (order.staff?.phoneNumber) {
                const agentMsg = `🔔 *Order Update*\n\nThe order for *${customerName}* has been updated to *${newStatus}*.\nAmount: ${totalAmount}`;
                console.log(`[OrderService] 💼 Notifying Agent ${order.staff.name} of status ${newStatus}`);
                await chatService.sendMessageToPhone(order.staff.phoneNumber, agentMsg, tenantId);
            }
        } catch (err) {
            console.error('[OrderService] Failed to send status change notifications:', err);
        }
    }
}

export const orderService = new OrderService();
