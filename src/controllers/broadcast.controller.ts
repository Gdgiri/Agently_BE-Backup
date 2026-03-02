import { Request, Response, NextFunction } from 'express';
import prisma from '../config/database';
import { whatsappService } from '../services/whatsapp.service';
import { TenantRequest } from '../middlewares/tenantResolver';

export class BroadcastController {
    /**
     * Send a simple broadcast
     */
    async send(req: TenantRequest, res: Response, next: NextFunction) {
        const { title, message, mediaUrl, recipients } = req.body;
        const tenantId = req.tenant!.id;

        const cleanTitle = title?.trim();
        const cleanMessage = message?.trim();
        const cleanMediaUrl = mediaUrl?.trim();

        if (!cleanTitle || !cleanMessage || !recipients || !Array.isArray(recipients)) {
            return res.status(400).json({ error: 'Missing required fields: title, message, recipients' });
        }

        try {
            const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
            if (!tenant?.accessToken || !tenant?.phoneNumberId) {
                return res.status(400).json({ error: 'WhatsApp credentials not configured for this tenant' });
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
                    tenantId
                }
            });

            // Simple loop with delay (as requested)
            // Note: In a real high-volume production app, we'd use a background worker.
            // But for a "SIMPLE" requirement, this loop is what's asked.

            // We run this in the background (no await for the whole loop) 
            // but we return the final counts in the response? 
            // The user said: "After sending broadcast, return: { success: true, totalRecipients, totalSent, totalFailed }"
            // This implies we SHOULD wait for it.

            for (const phone of recipients) {
                const result = await whatsappService.sendMessage(
                    tenant.accessToken,
                    tenant.phoneNumberId,
                    phone,
                    cleanMessage,
                    cleanMediaUrl
                );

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
