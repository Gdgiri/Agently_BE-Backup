
import { Request, Response, NextFunction } from 'express';
import prisma from '../../../config/database';
import { aiService } from '../../../ai/aiService';

export class OmniWebhookController {
    /**
     * 🧠 Universal Webhook Receiver: Handles incoming events from Workly and Orderly
     */
    async handleOmniEvent(req: Request, res: Response, next: NextFunction) {
        try {
            const { tenantId, event, data, apiKey } = req.body;

            // 1. Verify Tenant and API Key for Security
            const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
            if (!tenant || (tenant.worklyApiKey !== apiKey && tenant.orderlyApiKey !== apiKey)) {
                return res.status(401).json({ error: 'Unauthorized integration or Invalid API Key' });
            }

            console.log(`[OmniWebhook] 🧠 Event Received: ${event} for Tenant: ${tenantId}`);

            // 2. Process Intent: Some events require AI follow-up
            switch (event) {
                case 'ORDER_COMPLETED':
                    // Trigger an AI "Thank You" or survey on WhatsApp
                    console.log(`[OmniWebhook] Order Completed for Contact ${data.contactId}. Preparing AI notification.`);
                    // (Additional logic for triggering specific chat follow-ups)
                    break;
                case 'APPOINTMENT_REMINDER':
                    // Push a reminder to Agently's notification queue
                    break;
                case 'LOW_STOCK_ALERT':
                    // Notify Admin via Bot Studio
                    break;
            }

            res.status(200).json({ success: true, message: 'Event successfully routed to Agently Brain' });
        } catch (error) { next(error); }
    }
}

export const omniWebhookController = new OmniWebhookController();
