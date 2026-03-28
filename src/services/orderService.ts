
import { orderRepository } from '../repositories/orderRepository';
import { eventBus, SystemEvents } from '../events/eventBus';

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
        const order = await orderRepository.updateStatus(id, status);

        // Emit for webhooks/flows
        eventBus.emitSystemEvent(SystemEvents.ORDER_UPDATED, tenantId, {
            orderId: id,
            status: status
        });

        return order;
    }
}

export const orderService = new OrderService();
