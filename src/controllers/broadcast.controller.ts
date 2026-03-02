import { Request, Response, NextFunction } from 'express';
import prisma from '../config/database';
import { whatsappService } from '../services/whatsapp.service';
import { TenantRequest } from '../middlewares/tenantResolver';

export class BroadcastController {
    /**
     * Send a simple broadcast
     */
    async send(req: TenantRequest, res: Response, next: NextFunction) {
        const { title, message, mediaUrl, recipients, channel = 'WHATSAPP' } = req.body;
        const tenantId = req.tenant!.id;

        const cleanTitle = title?.trim();
        const cleanMessage = message?.trim();
        const cleanMediaUrl = mediaUrl?.trim();

        if (!cleanTitle || !cleanMessage || !recipients || !Array.isArray(recipients)) {
            return res.status(400).json({ error: 'Missing required fields: title, message, recipients' });
        }

        try {
            const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });

            if (channel === 'WHATSAPP' && (!tenant?.accessToken || !tenant?.phoneNumberId)) {
                return res.status(400).json({ error: 'WhatsApp credentials not configured for this tenant' });
            }

            if (channel === 'INSTAGRAM' && (!tenant?.instagramAccessToken || !tenant?.instagramPageId)) {
                return res.status(400).json({ error: 'Instagram credentials not configured for this tenant' });
            }

            let totalSent = 0;
            let totalFailed = 0;
            const totalRecipients = recipients.length;

            // Create broadcast record first
            const broadcast = await prisma.broadcast.create({
                data: {
                    title: cleanTitle,
                    message: cleanMessage,
                    mediaUrl: cleanMediaUrl,
                    totalRecipients,
                    tenantId,
                    channel
                }
            });

            // Import services
            const { instagramService } = await import('../services/instagram.service');

            for (const recipientId of recipients) {
                let result;
                if (channel === 'INSTAGRAM') {
                    result = await instagramService.sendMessage(
                        tenant!.instagramAccessToken!,
                        tenant!.instagramPageId!,
                        recipientId,
                        cleanMessage,
                        cleanMediaUrl
                    );
                } else {
                    result = await whatsappService.sendMessage(
                        tenant!.accessToken!,
                        tenant!.phoneNumberId!,
                        recipientId,
                        cleanMessage,
                        cleanMediaUrl
                    );
                }

                if (result.success) {
                    totalSent++;
                } else {
                    totalFailed++;
                }

                // Add 300ms delay between sends
                await whatsappService.delay(300);
            }

            // Update broadcast record with final counts
            await prisma.broadcast.update({
                where: { id: broadcast.id },
                data: {
                    totalSent,
                    totalFailed
                }
            });

            res.json({
                success: true,
                totalRecipients,
                totalSent,
                totalFailed
            });

        } catch (error) {
            next(error);
        }
    }
}

export const broadcastController = new BroadcastController();
