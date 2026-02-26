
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

    async updateStatus(id: string, status: string) {
        return orderRepository.updateStatus(id, status);
    }
}

export const orderService = new OrderService();
