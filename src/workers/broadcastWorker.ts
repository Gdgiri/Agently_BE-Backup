import prisma from '../config/database';
import { WhatsappSenderService } from '../services/whatsappSender.service';

export class BroadcastWorker {
    /**
     * Process a specific campaign
     */
    async processCampaign(campaignId: string) {
        const campaign = await prisma.campaign.findUnique({
            where: { id: campaignId },
            include: {
                tenant: true,
                recipients: {
                    where: {
                        OR: [
                            { status: 'PENDING' },
                            { status: 'FAILED', retryCount: { lt: 3 } }
                        ]
                    }
                }
            }
        });

        if (!campaign || campaign.status === 'COMPLETED') return;

        // Update campaign status to RUNNING
        await prisma.campaign.update({
            where: { id: campaignId },
            data: { status: 'RUNNING' }
        });

        const { tenant } = campaign;
        if (!tenant.accessToken || !tenant.phoneNumberId) {
            console.error(`[BroadcastWorker] Tenant ${tenant.id} missing credentials`);
            await prisma.campaign.update({
                where: { id: campaignId },
                data: { status: 'FAILED' }
            });
            return;
        }

        const sender = new WhatsappSenderService(tenant.accessToken, tenant.phoneNumberId);
        const template = await prisma.messageTemplate.findUnique({ where: { id: campaign.templateId } });

        if (!template) {
            console.error(`[BroadcastWorker] Template ${campaign.templateId} not found`);
            return;
        }

        let sent = 0;
        let failed = 0;

        // Process recipients in chunks to avoid blocking/overloading
        const chunkSize = 20;
        for (let i = 0; i < campaign.recipients.length; i += chunkSize) {
            const chunk = campaign.recipients.slice(i, i + chunkSize);

            await Promise.all(chunk.map(async (recipient) => {
                const contact = await prisma.contact.findUnique({ where: { id: recipient.contactId } });
                if (!contact) return;

                const params = campaign.templateParams as string[] || [];
                const components = params.length > 0 ? [
                    {
                        type: 'body',
                        parameters: params.map(text => ({ type: 'text', text }))
                    }
                ] : [];

                const result = await sender.sendTemplate(
                    contact.phoneNumber,
                    template.name,
                    template.language,
                    components
                );

                if (result.success) {
                    await prisma.campaignRecipient.update({
                        where: { id: recipient.id },
                        data: {
                            status: 'SENT',
                            sentAt: new Date(),
                            metaMessageId: result.data?.messages?.[0]?.id
                        }
                    });
                    sent++;
                } else {
                    await prisma.campaignRecipient.update({
                        where: { id: recipient.id },
                        data: {
                            status: 'FAILED',
                            errorMessage: result.error,
                            retryCount: { increment: 1 }
                        }
                    });
                    failed++;
                }
            }));

            // Optional: Small delay between chunks to be nice to the API/Event loop
            await new Promise(resolve => setTimeout(resolve, 500));
        }

        // Finalize campaign status
        await prisma.campaign.update({
            where: { id: campaignId },
            data: {
                status: 'COMPLETED',
                completedAt: new Date(),
                totalSent: { increment: sent },
                totalFailed: { increment: failed }
            }
        });

        console.log(`[BroadcastWorker] Campaign ${campaignId} finished. Sent: ${sent}, Failed: ${failed}`);
    }

    /**
     * Find and process all due scheduled campaigns
     */
    async processScheduledCampaigns() {
        const now = new Date();
        const pendingCampaigns = await prisma.campaign.findMany({
            where: {
                status: 'DRAFT', // or 'SCHEDULED' if we had that specific state
                scheduledAt: { lte: now }
            }
        });

        for (const campaign of pendingCampaigns) {
            console.log(`[BroadcastWorker] Starting scheduled campaign: ${campaign.name} (${campaign.id})`);
            // We run it without 'await' if we want to process multiple campaigns in parallel, 
            // but for a simple implementation, sequential is safer.
            await this.processCampaign(campaign.id);
        }
    }
}

export const broadcastWorker = new BroadcastWorker();
