
import prisma from '../config/database';

export class TemplateRepository {
    async findAll(tenantId: string) {
        return prisma.messageTemplate.findMany({
            where: { tenantId },
            include: { history: { orderBy: { createdAt: 'desc' }, take: 5 } },
        });
    }

    async findById(id: string, tenantId: string) {
        return prisma.messageTemplate.findFirst({
            where: { id, tenantId },
            include: { history: true },
        });
    }

    async create(data: { name: string; category: string; language: string; content: any; tenantId: string }) {
        return prisma.messageTemplate.create({ data });
    }


    async updateStatus(id: string, status: string, metaTemplateId?: string, reason?: string) {
        await prisma.messageTemplate.update({
            where: { id },
            data: {
                status,
                metaTemplateId: metaTemplateId || undefined,
                lastSyncedAt: new Date()
            }
        });
        await prisma.templateStatusHistory.create({
            data: { templateId: id, status, reason },
        });
    }

    async upsertFromMeta(name: string, tenantId: string, data: any) {
        return prisma.messageTemplate.upsert({
            where: { name_tenantId: { name, tenantId } },
            create: { name, tenantId, ...data },
            update: { ...data },
        });
    }

    async delete(id: string, tenantId: string) {
        // Delete history first due to FK constraint (no cascade in schema)
        await prisma.templateStatusHistory.deleteMany({
            where: { templateId: id }
        });

        return prisma.messageTemplate.delete({
            where: { id }
        });
    }
}

export const templateRepository = new TemplateRepository();
