
import { contactRepository } from '../repositories/contactRepository';
import { tagRepository } from '../repositories/tagRepository';
import { eventBus, SystemEvents } from '../events/eventBus';
import prisma from '../config/database';

export class ContactService {
    async getAll(tenantId: string) {
        const contacts = await contactRepository.findAll(tenantId);
        return contacts.map(c => ({
            ...c,
            tags: c.tags.map(t => t.tag.name) // Flatten tags to array of strings
        }));
    }

    async getById(id: string, tenantId: string) {
        const c = await contactRepository.findById(id, tenantId);
        if (!c) return null;
        return {
            ...c,
            tags: c.tags.map(t => t.tag.name) // Flatten tags
        };
    }

    async create(data: { phoneNumber: string; name?: string; tenantId: string; tags?: string[] }) {
        const { tags, ...rest } = data;
        const contact = await contactRepository.create(rest);

        if (tags && tags.length > 0) {
            for (const tagName of tags) {
                try {
                    let tag = await tagRepository.findByName(tagName, data.tenantId);
                    if (!tag) {
                        tag = await tagRepository.create({ name: tagName, tenantId: data.tenantId });
                    }
                    await contactRepository.addTag(contact.id, tag.id);
                } catch (err) {
                    console.error(`Failed to add tag ${tagName} to new contact ${contact.id}`, err);
                }
            }
        }

        return contact;
    }

    async upsert(phoneNumber: string, tenantId: string, name?: string) {
        return contactRepository.upsert(phoneNumber, tenantId, name);
    }

    async update(id: string, tenantId: string, data: { name?: string; email?: string; company?: string; phoneNumber?: string; leadStage?: string; serviceInterest?: string; assignedStaffId?: string; sourceCampaignId?: string }) {
        return contactRepository.update(id, tenantId, data);
    }

    /**
     * Derives lead stage based on appointments.
     */
    async deriveAndSetLeadStage(contactId: string, tenantId: string) {
        try {
            const latestAppt = await prisma.appointment.findFirst({
                where: { contactId, tenantId },
                orderBy: { startTime: 'desc' }
            });

            let stage = 'NEW';
            if (latestAppt) {
                switch (latestAppt.status) {
                    case 'SCHEDULED':
                    case 'CONFIRMED':
                        stage = 'VIEWING_SCHEDULED';
                        break;
                    case 'COMPLETED':
                        stage = 'CLOSED_WON';
                        break;
                    case 'CANCELLED':
                        stage = 'LOST';
                        break;
                    case 'PENDING':
                    default:
                        stage = 'HOT_LEAD';
                        break;
                }
            }

            // Apply update only if we calculated something meaningful
            if (stage !== 'NEW' || latestAppt) {
                await this.update(contactId, tenantId, { leadStage: stage });
                console.log(`[CRM] Lead ${contactId} promoted to stage: ${stage}`);
            }
            return stage;
        } catch (err) {
            console.error(`[CRM] Stage derivation failed for contact ${contactId}:`, err);
            return null;
        }
    }

    async addTag(contactId: string, tagId: string, tenantId: string) {
        const result = await contactRepository.addTag(contactId, tagId);
        eventBus.emitSystemEvent(SystemEvents.TAG_ADDED, tenantId, { contactId, tagId });
        return result;
    }

    async removeTag(contactId: string, tagId: string) {
        return contactRepository.removeTag(contactId, tagId);
    }

    async importContacts(contacts: { name?: string; phoneNumber: string; tags?: string[] }[], tenantId: string) {
        const results = [];
        for (const contact of contacts) {
            try {
                // 1. Upsert contact
                const savedContact = await contactRepository.upsert(contact.phoneNumber, tenantId, contact.name);

                // 2. Handle tags if present
                if (contact.tags && contact.tags.length > 0) {
                    for (const tagName of contact.tags) {
                        try {
                            // Find or create tag
                            let tag = await tagRepository.findByName(tagName, tenantId);
                            if (!tag) {
                                tag = await tagRepository.create({ name: tagName, tenantId });
                            }
                            await contactRepository.addTag(savedContact.id, tag.id);
                        } catch (err) {
                            console.error(`Failed to add tag ${tagName} to contact ${savedContact.id}`, err);
                        }
                    }
                }
                results.push(savedContact);
            } catch (error) {
                console.error(`Failed to import contact ${contact.phoneNumber}`, error);
            }
        }
        return results;
    }
}

export class TagService {
    async getAll(tenantId: string) {
        const tags = await tagRepository.findAll(tenantId);
        return tags.map((t: any) => ({
            id: t.id,
            name: t.name,
            color: t.color,
            contactCount: t._count?.contacts || 0
        }));
    }

    async create(data: { name: string; color?: string; tenantId: string }) {
        const tag = await tagRepository.create(data);
        return {
            ...tag,
            contactCount: 0
        };
    }

    async delete(id: string, tenantId: string) {
        return tagRepository.delete(id, tenantId);
    }
}

export const contactService = new ContactService();
export const tagService = new TagService();
