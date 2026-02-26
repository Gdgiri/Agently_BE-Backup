
import prisma from '../config/database';

export class TagRepository {
    async findAll(tenantId: string) {
        return prisma.tag.findMany({
            where: { tenantId },
            include: {
                _count: {
                    select: { contacts: true }
                }
            }
        });
    }

    async create(data: { name: string; color?: string; tenantId: string }) {
        return prisma.tag.create({ data });
    }

    async delete(id: string, tenantId: string) {
        return prisma.tag.deleteMany({ where: { id, tenantId } });
    }

    async findByName(name: string, tenantId: string) {
        return prisma.tag.findFirst({ where: { name, tenantId } });
    }
}

export const tagRepository = new TagRepository();
