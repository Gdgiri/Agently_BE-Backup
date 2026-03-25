
import prisma from '../config/database';

export class ContactRepository {
    async findAll(tenantId: string) {
        return prisma.contact.findMany({
            where: { tenantId },
            include: { 
                tags: { include: { tag: true } },
                assignedStaff: { select: { id: true, name: true } },
                sourceCampaign: { select: { id: true, name: true, slug: true } }
            },
            orderBy: { createdAt: 'desc' },
        });
    }

    async findById(id: string, tenantId: string) {
        return prisma.contact.findFirst({
            where: { id, tenantId },
            include: { 
                tags: { include: { tag: true } }, 
                conversations: true,
                assignedStaff: { select: { id: true, name: true } },
                sourceCampaign: { select: { id: true, name: true, slug: true } }
            },
        });
    }

    async create(data: { phoneNumber: string; name?: string; tenantId: string }) {
        return prisma.contact.create({ data });
    }

    async upsert(phoneNumber: string, tenantId: string, name?: string) {
        return prisma.contact.upsert({
            where: { phoneNumber_tenantId: { phoneNumber, tenantId } },
            create: { phoneNumber, tenantId, name },
            update: { name: name || undefined },
        });
    }

    async upsertByInstagram(instagramId: string, tenantId: string, name?: string, profilePicUrl?: string) {
        return prisma.contact.upsert({
            where: { instagramId_tenantId: { instagramId, tenantId } },
            create: { instagramId, tenantId, name, profilePicUrl },
            update: {
                name: name || undefined,
                profilePicUrl: profilePicUrl || undefined
            },
        });
    }

    async upsertByTelegram(telegramId: string, tenantId: string, name?: string, profilePicUrl?: string) {
        const existing = await prisma.contact.findFirst({
            where: { telegramId, tenantId }
        });

        if (existing) {
            return prisma.contact.update({
                where: { id: existing.id },
                data: {
                    name: name || undefined,
                    profilePicUrl: profilePicUrl || undefined
                }
            });
        }

        return prisma.contact.create({
            data: { telegramId, tenantId, name, profilePicUrl }
        });
    }

    async upsertByEmail(email: string, tenantId: string, name?: string) {
        // Find existing contact by email or create new
        const existing = await prisma.contact.findFirst({
            where: { email, tenantId }
        });

        if (existing) {
            if (name && !existing.name) {
                return prisma.contact.update({
                    where: { id: existing.id },
                    data: { name }
                });
            }
            return existing;
        }

        return prisma.contact.create({
            data: { email, tenantId, name }
        });
    }

    async addTag(contactId: string, tagId: string) {
        return prisma.contactTag.upsert({
            where: { contactId_tagId: { contactId, tagId } },
            create: { contactId, tagId },
            update: {},
        });
    }

    async update(id: string, tenantId: string, data: { name?: string; email?: string; company?: string; phoneNumber?: string; profilePicUrl?: string }) {
        return prisma.contact.update({
            where: { id },
            data,
        });
    }

    async removeTag(contactId: string, tagId: string) {
        return prisma.contactTag.delete({
            where: { contactId_tagId: { contactId, tagId } },
        });
    }
}

export const contactRepository = new ContactRepository();
