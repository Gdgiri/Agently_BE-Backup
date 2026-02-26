
import prisma from '../config/database';

export class CampaignRepository {
    async findAll(tenantId: string) {
        return prisma.campaign.findMany({
            where: { tenantId },
            include: { _count: { select: { recipients: true } } },
            orderBy: { createdAt: 'desc' },
        });
    }

    async findById(id: string, tenantId: string) {
        return prisma.campaign.findFirst({
            where: { id, tenantId },
            include: { recipients: true },
        });
    }

    async create(data: any) {
        return prisma.campaign.create({ data });
    }

    async updateStatus(id: string, data: any) {
        return prisma.campaign.update({ where: { id }, data });
    }
}

export const campaignRepository = new CampaignRepository();
