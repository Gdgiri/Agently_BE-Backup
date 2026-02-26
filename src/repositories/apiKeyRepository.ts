
import prisma from '../config/database';

export class ApiKeyRepository {
    async findByKey(key: string) {
        return prisma.apiKey.findUnique({
            where: { key },
            include: { tenant: true }
        });
    }

    async create(tenantId: string, name?: string) {
        const key = `wa_live_${Math.random().toString(36).substring(2, 15)}${Math.random().toString(36).substring(2, 15)}`;
        return prisma.apiKey.create({
            data: {
                key,
                name,
                tenantId,
                status: 'ACTIVE'
            }
        });
    }

    async updateStatus(id: string, status: 'ACTIVE' | 'REVOKED') {
        return prisma.apiKey.update({
            where: { id },
            data: { status }
        });
    }

    async updateLastUsed(id: string) {
        return prisma.apiKey.update({
            where: { id },
            data: { lastUsed: new Date() }
        });
    }

    async findByTenant(tenantId: string) {
        return prisma.apiKey.findMany({
            where: { tenantId }
        });
    }
}

export const apiKeyRepository = new ApiKeyRepository();
