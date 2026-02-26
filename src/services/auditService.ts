
import prisma from '../config/database';

export class AuditService {
    async log(data: { userId?: string; tenantId: string; action: string; resource: string; payload?: any }) {
        return prisma.auditLog.create({ data });
    }

    async getByTenant(tenantId: string, limit = 50) {
        return prisma.auditLog.findMany({
            where: { tenantId },
            orderBy: { createdAt: 'desc' },
            take: limit,
        });
    }
}

export const auditService = new AuditService();
