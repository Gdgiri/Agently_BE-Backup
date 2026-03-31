
import prisma from '../config/database';

export class OrderRepository {
    async findAll(tenantId: string) {
        return (prisma as any).order.findMany({
            where: { tenantId },
            include: { items: true, contact: true, staff: true },
            orderBy: { createdAt: 'desc' },
        });
    }

    async findById(id: string, tenantId: string) {
        return (prisma as any).order.findFirst({
            where: { id, tenantId },
            include: { items: true, contact: true, staff: true },
        });
    }

    async create(data: { contactId: string; tenantId: string; staffId?: string; totalAmount: number; currency: string; items: any[] }) {
        const { items, ...orderData } = data;
        return (prisma as any).order.create({
            data: {
                ...orderData,
                items: { createMany: { data: items } },
            },
            include: { items: true, staff: true },
        });
    }

    async updateStatus(id: string, status: string) {
        return prisma.order.update({ where: { id }, data: { status } });
    }
}

export const orderRepository = new OrderRepository();
