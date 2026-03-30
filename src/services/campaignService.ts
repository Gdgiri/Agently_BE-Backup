
import prisma from '../config/database';
import { MetaService } from '../integrations/MetaService';
import { eventBus, SystemEvents } from '../events/eventBus';

export class CampaignService {
    async getAll(tenantId: string) {
        return prisma.campaign.findMany({
            where: { tenantId },
            include: { _count: { select: { recipients: true } } },
            orderBy: { createdAt: 'desc' },
        });
    }

    async getById(id: string, tenantId: string) {
        return prisma.campaign.findFirst({
            where: { id, tenantId },
            include: {
                recipients: {
                    include: {
                        contact: {
                            select: {
                                name: true,
                                phoneNumber: true
                            }
                        }
                    }
                }
            },
        });
    }

    async create(data: { name: string; templateId: string; tenantId: string; channel?: string; audience: { tagIds?: string[]; contactIds?: string[] }; templateParams?: string[]; scheduledAt?: string }) {
        // Resolve audience: get contacts from tags or direct IDs
        let contactIds: string[] = data.audience.contactIds || [];

        if (data.audience.tagIds && data.audience.tagIds.length > 0) {
            const tagContacts = await prisma.contactTag.findMany({
                where: { tagId: { in: data.audience.tagIds } },
                select: { contactId: true },
            });
            contactIds = [...new Set([...contactIds, ...tagContacts.map(tc => tc.contactId)])];
        }

        const campaign = await prisma.campaign.create({
            data: {
                name: data.name,
                templateId: data.templateId,
                tenantId: data.tenantId,
                channel: data.channel || 'WHATSAPP',
                slug: (data as any).slug || (data as any).key, // Support both 'slug' or 'key' from frontend wizard
                triggerKeywords: (data as any).triggerKeywords,
                templateParams: data.templateParams || [],
                serviceInterest: (data as any).serviceInterest,
                scheduledAt: data.scheduledAt ? new Date(data.scheduledAt) : null,
                recipients: {
                    createMany: {
                        data: contactIds.map(contactId => ({ contactId })),
                    },
                },
                products: (data as any).productIds ? {
                    connect: (data as any).productIds.map((id: string) => ({ id }))
                } : undefined
            },
            include: { recipients: true, products: true },
        });

        return campaign;
    }

    async execute(campaignId: string, tenantId: string) {
        const campaign = await prisma.campaign.findFirst({
            where: { id: campaignId, tenantId },
            include: { recipients: true },
        });

        if (!campaign) throw new Error('Campaign not found');

        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });

        if (campaign.channel === 'INSTAGRAM') {
            if (!tenant?.instagramAccessToken || !tenant?.instagramPageId) {
                throw new Error('Tenant Instagram credentials not configured');
            }
        } else {
            if (!tenant?.accessToken || !tenant?.wabaId) {
                throw new Error('Tenant Meta credentials not configured');
            }
        }

        const template = campaign.channel === 'WHATSAPP'
            ? await prisma.messageTemplate.findUnique({ where: { id: campaign.templateId } })
            : null;

        if (campaign.channel === 'WHATSAPP' && !template) throw new Error('Template not found');
        if (campaign.channel === 'WHATSAPP' && typeof template?.name !== 'string') {
            console.error(`[CampaignService] ❌ CRITICAL: Invalid template name for campaign ${campaignId}:`, template?.name);
            throw new Error(`Invalid template name: ${template?.name}`);
        }

        await prisma.campaign.update({ where: { id: campaignId }, data: { status: 'RUNNING' } });

        const { instagramService } = await import('./instagram.service');
        const metaService = new MetaService(tenant!.accessToken!, tenant!.phoneNumberId || tenant!.wabaId || '');
        let totalSent = 0;
        let totalFailed = 0;

        for (const recipient of campaign.recipients) {
            try {
                const contact = await prisma.contact.findUnique({ where: { id: recipient.contactId } });
                if (!contact) continue;

                let result: any;
                if (campaign.channel === 'INSTAGRAM') {
                    const messageText = (campaign.templateParams as string[])?.[0] || 'Hello from Instagram!';
                    result = await instagramService.sendMessage(
                        tenant!.instagramAccessToken!,
                        tenant!.instagramPageId!,
                        contact.instagramId!,
                        messageText
                    );
                } else {
                    const params = campaign.templateParams as string[];
                    const components = params && params.length > 0 ? [
                        {
                            type: 'body',
                            parameters: params.map(text => ({
                                type: 'text',
                                text
                            }))
                        }
                    ] : [];

                    result = await metaService.sendTemplate(contact.phoneNumber!, template!.name, template!.language, components);
                }

                if (result.success) {
                    await prisma.campaignRecipient.update({
                        where: { id: recipient.id },
                        data: {
                            status: 'SENT',
                            sentAt: new Date(),
                            metaMessageId: result.data?.messages?.[0]?.id || result.messages?.[0]?.id
                        },
                    });
                    totalSent++;
                } else {
                    throw new Error(result.error || 'Failed to send');
                }
            } catch (error: any) {
                await prisma.campaignRecipient.update({
                    where: { id: recipient.id },
                    data: { status: 'FAILED', errorMessage: error.message },
                });
                totalFailed++;
            }
        }

        await prisma.campaign.update({
            where: { id: campaignId },
            data: { status: 'COMPLETED', completedAt: new Date(), totalSent, totalFailed },
        });

        return { totalSent, totalFailed };
    }

    /**
     * Trigger a campaign manually for a single contact (e.g., via Keyword)
     */
    async triggerForContact(campaignId: string, tenantId: string, contactId: string) {
        console.log(`[CampaignService] 🎯 Triggering Campaign ${campaignId} for Contact ${contactId}`);
        
        const campaign = await prisma.campaign.findFirst({
            where: { id: campaignId, tenantId }
        });

        if (!campaign) throw new Error('Campaign not found');

        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        if (!tenant?.accessToken || !tenant?.wabaId) throw new Error('Tenant credentials not configured');

        const template = await prisma.messageTemplate.findUnique({ where: { id: campaign.templateId } });
        if (!template) throw new Error('Template not found');

        const contact = await prisma.contact.findUnique({ where: { id: contactId } });
        if (!contact || !contact.phoneNumber) throw new Error('Contact phone number missing');

        const metaService = new MetaService(tenant.accessToken, tenant.phoneNumberId || tenant.wabaId);
        
        const params = campaign.templateParams as string[];
        const components = params && params.length > 0 ? [
            {
                type: 'body',
                parameters: params.map(text => ({
                    type: 'text',
                    text
                }))
            }
        ] : [];

        try {
            const result = await metaService.sendTemplate(contact.phoneNumber, template.name, template.language, components);
            
            // Safe recording: Find existing recipient or create new one
            const existing = await prisma.campaignRecipient.findFirst({
                where: { campaignId, contactId }
            });

            if (existing) {
                await prisma.campaignRecipient.update({
                    where: { id: existing.id },
                    data: {
                        status: 'SENT',
                        sentAt: new Date(),
                        metaMessageId: result.data?.messages?.[0]?.id || result.messages?.[0]?.id
                    }
                });
            } else {
                await prisma.campaignRecipient.create({
                    data: {
                        campaignId,
                        contactId,
                        status: 'SENT',
                        sentAt: new Date(),
                        metaMessageId: result.data?.messages?.[0]?.id || result.messages?.[0]?.id
                    }
                });
            }

            console.log(`[CampaignService] ✅ Trigger SUCCESS: Template ${template.name} sent to ${contact.phoneNumber}`);
            return { success: true };
        } catch (error: any) {
            console.error(`[CampaignService] ❌ Trigger FAILED for ${contact.phoneNumber}:`, error.message);
            
            const existing = await prisma.campaignRecipient.findFirst({
                where: { campaignId, contactId }
            });

            if (existing) {
                await prisma.campaignRecipient.update({
                    where: { id: existing.id },
                    data: { status: 'FAILED', errorMessage: error.message }
                });
            } else {
                await prisma.campaignRecipient.create({
                    data: {
                        campaignId,
                        contactId,
                        status: 'FAILED',
                        errorMessage: error.message
                    }
                });
            }
            throw error;
        }
    }

    async handleStatusUpdate(metaMessageId: string, status: string) {
        const normalizedStatus = status.toUpperCase();
        console.log(`[CampaignService][StatusUpdate] Received status "${status}" for message: ${metaMessageId}`);

        const recipient = await prisma.campaignRecipient.findUnique({
            where: { metaMessageId },
            include: { campaign: true }
        });

        if (!recipient) {
            console.log(`[CampaignService][Mapping] No recipient found for wamid ${metaMessageId}. (Likely a regular chat)`);
            return;
        }

        const campaignId = recipient.campaignId;
        const tenantId = recipient.campaign.tenantId;

        console.log(`[CampaignService][Mapping] Found Recipient for wamid ${metaMessageId} | Campaign: ${campaignId} | Contact: ${recipient.contactId}`);

        try {
            let updatePayload: any = null;

            await prisma.$transaction(async (tx) => {
                const currentRecipient = await tx.campaignRecipient.findUnique({
                    where: { id: recipient.id },
                    select: { deliveredAt: true, readAt: true, status: true }
                });

                if (!currentRecipient) return;

                const updateData: any = { status: normalizedStatus };
                const campaignUpdate: any = {};

                // 1. Handle DELIVERED logic
                if ((normalizedStatus === 'DELIVERED' || normalizedStatus === 'READ') && !currentRecipient.deliveredAt) {
                    updateData.deliveredAt = new Date();
                    campaignUpdate.totalDelivered = { increment: 1 };
                    console.log(`[CampaignService][Mapping] wamid ${metaMessageId} -> Campaign ${campaignId}: Marking as DELIVERED`);
                }

                // 2. Handle READ logic
                if (normalizedStatus === 'READ' && !currentRecipient.readAt) {
                    updateData.readAt = new Date();
                    campaignUpdate.totalRead = { increment: 1 };
                    console.log(`[CampaignService][Mapping] wamid ${metaMessageId} -> Campaign ${campaignId}: Marking as READ`);
                }

                // Apply recipient update if status changed or timestamps added
                if (Object.keys(updateData).length > 0) {
                    await tx.campaignRecipient.update({
                        where: { id: recipient.id },
                        data: updateData
                    });
                }

                // Apply campaign counters update if needed
                if (Object.keys(campaignUpdate).length > 0) {
                    await tx.campaign.update({
                        where: { id: campaignId },
                        data: campaignUpdate
                    });

                    updatePayload = {
                        campaignId,
                        ...campaignUpdate
                    };
                }
            }, { timeout: 10000 }); // Increase timeout to 10s

            // Emit event AFTER transaction commit to avoid race conditions
            if (updatePayload) {
                console.log(`[CampaignService] Transaction committed. Signaling update for Campaign ${campaignId}`);
                eventBus.emitSystemEvent(SystemEvents.CAMPAIGN_UPDATED, tenantId, updatePayload);
            }
        } catch (error) {
            console.error(`[CampaignService][Error] Failed to process status update for ${metaMessageId}:`, error);
        }
    }

    async update(id: string, tenantId: string, data: any) {
        // Only allow updating name and templateParams if not running
        const campaign = await prisma.campaign.findFirst({ where: { id, tenantId } });
        if (!campaign) throw new Error('Campaign not found');

        if (campaign.status === 'RUNNING') {
            throw new Error('Cannot update a running campaign');
        }

        return prisma.campaign.update({
            where: { id },
            data: {
                name: data.name,
                templateParams: data.templateParams,
                triggerKeywords: data.triggerKeywords,
                serviceInterest: data.serviceInterest,
                slug: data.slug || data.key,
                products: data.productIds ? {
                    set: data.productIds.map((id: string) => ({ id }))
                } : undefined
            }
        });
    }

    async verifyKeyword(keyword: string, tenantId: string) {
        // Check campaigns
        const existingCampaign = await prisma.campaign.findFirst({
            where: {
                tenantId,
                triggerKeywords: {
                    contains: keyword
                }
            }
        });

        if (existingCampaign) return { available: false, type: 'CAMPAIGN', name: existingCampaign.name };

        // Check flows triggerKeywords
        const existingFlow = await (prisma as any).flow.findFirst({
            where: {
                tenantId,
                data: {
                    path: ['triggerKeywords'],
                    array_contains: keyword
                }
            }
        });

        if (existingFlow) return { available: false, type: 'FLOW', name: existingFlow.name };

        return { available: true };
    }

    async delete(id: string, tenantId: string) {
        const campaign = await prisma.campaign.findFirst({ where: { id, tenantId } });
        if (!campaign) throw new Error('Campaign not found');

        // Delete recipients first (cascade might not be set in dev)
        await prisma.campaignRecipient.deleteMany({ where: { campaignId: id } });

        return prisma.campaign.delete({ where: { id } });
    }
}

export const campaignService = new CampaignService();
