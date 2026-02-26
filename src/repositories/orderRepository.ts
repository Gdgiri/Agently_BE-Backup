
import prisma from '../config/database';

export class OrderRepository {
    async findAll(tenantId: string) {
        return prisma.order.findMany({
            where: { tenantId },
            include: { items: true, contact: true },
            orderBy: { createdAt: 'desc' },
        });
    }

    async findById(id: string, tenantId: string) {
        return prisma.order.findFirst({
            where: { id, tenantId },
            include: { items: true, contact: true },
        });
    }

    async create(data: { contactId: string; tenantId: string; totalAmount: number; currency: string; items: any[] }) {
        const { items, ...orderData } = data;
        return prisma.order.create({
            data: {
                ...orderData,
                items: { createMany: { data: items } },
            },
            include: { items: true },
        });
    }

    async updateStatus(id: string, status: string) {
        return prisma.order.update({ where: { id }, data: { status } });
    }
}

export const orderRepository = new OrderRepository();
