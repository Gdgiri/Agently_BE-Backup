
import prisma from '../config/database';

export class WebhookRepository {
    async findAll(tenantId: string) {
        return prisma.webhookSubscription.findMany({ where: { tenantId } });
    }

    async findByEventType(tenantId: string, eventType: string) {
        return prisma.webhookSubscription.findMany({
            where: {
                tenantId,
                eventTypes: { array_contains: eventType },
            },
        });
    }

    async create(data: { url: string; eventTypes: string[]; tenantId: string }) {
        return prisma.webhookSubscription.create({ data });
    }

    async delete(id: string, tenantId: string) {
        return prisma.webhookSubscription.deleteMany({ where: { id, tenantId } });
    }

    async logEvent(data: { eventType: string; payload: any; status: string }) {
        return prisma.eventLog.create({ data });
    }
}

export const webhookRepository = new WebhookRepository();
