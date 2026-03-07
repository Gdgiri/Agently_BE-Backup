
import { Request, Response } from 'express';
import { chatService } from '../services/chatService';

export class TelegramWebhookHandler {
    async verify(req: Request, res: Response) {
        res.status(200).send('Telegram Webhook is active and waiting for POST requests.');
    }

    async receive(req: Request, res: Response) {
        const { tenantId } = req.params;
        const body = req.body;

        // console.log(`[TelegramWebhook] 📩 Received update for tenant ${tenantId}:`, JSON.stringify(body, null, 2));

        // Always respond 200 to Telegram
        res.sendStatus(200);

        // Process in background
        setImmediate(async () => {
            try {
                if (body.message) {
                    const fromId = body.message.from.id.toString();
                    const text = body.message.text || '';
                    const messageId = body.message.message_id.toString();
                    const firstName = body.message.from.first_name || '';
                    const lastName = body.message.from.last_name || '';
                    const fullName = `${firstName} ${lastName}`.trim();

                    await chatService.handleInboundTelegramMessage(
                        tenantId,
                        fromId,
                        text,
                        messageId,
                        { name: fullName }
                    );
                } else if (body.callback_query) {
                    const fromId = body.callback_query.from.id.toString();
                    const text = body.callback_query.data || '';
                    const messageId = body.callback_query.message.message_id.toString();
                    const firstName = body.callback_query.from.first_name || '';
                    const lastName = body.callback_query.from.last_name || '';
                    const fullName = `${firstName} ${lastName}`.trim();

                    await chatService.handleInboundTelegramMessage(
                        tenantId,
                        fromId,
                        text,
                        messageId,
                        { name: fullName, buttonId: text }
                    );
                }
            } catch (error) {
                console.error('[TelegramWebhook] Background processing error:', error);
            }
        });
    }
}

export const telegramWebhookHandler = new TelegramWebhookHandler();
