
import { Request, Response } from 'express';
import { chatService } from '../services/chatService';
import { metaConfig } from '../config';

export class WhatsAppWebhookHandler {
    // GET /webhooks/whatsapp — Meta Verification
    async verify(req: Request, res: Response) {
        const mode = req.query['hub.mode'];
        const token = req.query['hub.verify_token'];
        const challenge = req.query['hub.challenge'];
        const { tenantId } = req.params;

        let expectedToken = metaConfig.verifyToken;

        // If tenantId is provided in URL, try to look up their specific verify token
        if (tenantId) {
            try {
                const prisma = (await import('../config/database')).default;
                const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
                if (tenant?.verifyToken) {
                    expectedToken = tenant.verifyToken;
                }
            } catch (error) {
                console.error('[Webhook] Error looking up tenant verify token:', error);
            }
        }

        if (mode === 'subscribe' && token === expectedToken) {
            console.log(`[Webhook] Verification successful ${tenantId ? `for tenant ${tenantId}` : '(global)'}`);
            return res.status(200).send(challenge);
        }

        console.warn(`[Webhook] Verification failed. Expected: ${expectedToken}, Got: ${token}`);
        return res.sendStatus(403);
    }

    // POST /webhooks/whatsapp — Inbound Messages & Status Updates
    async receive(req: Request, res: Response) {
        try {
            const body = req.body;
            console.log(`[Webhook] Raw body received:`, JSON.stringify(body).substring(0, 100));

            if (body.object !== 'whatsapp_business_account') {
                return res.sendStatus(404);
            }

            for (const entry of body.entry) {
                const wabaId = entry.id;

                for (const change of entry.changes) {
                    if (change.field !== 'messages') continue;

                    const value = change.value;

                    // Handle inbound messages
                    if (value.messages) {
                        for (const message of value.messages) {
                            const from = message.from;
                            let content = '';

                            if (message.type === 'text') {
                                content = message.text?.body || '';
                            } else if (message.type === 'interactive') {
                                const interactive = message.interactive;
                                if (interactive.type === 'button_reply') {
                                    content = interactive.button_reply.title || interactive.button_reply.id;
                                } else if (interactive.type === 'list_reply') {
                                    content = interactive.list_reply.title || interactive.list_reply.id;
                                } else if (interactive.type === 'nfm_reply') {
                                    // WhatsApp Flows Response
                                    const responseJson = JSON.parse(interactive.nfm_reply.response_json);
                                    content = `[Flow Response] ${JSON.stringify(responseJson)}`;
                                }
                            } else {
                                content = message.caption || '[Media]';
                            }

                            const metaMessageId = message.id;

                            console.log(`[Webhook] Processing message type: ${message.type}, content: "${content}"`);
                            await chatService.handleInboundMessage(wabaId, from, content, metaMessageId);
                        }
                    }

                    // Handle status updates
                    if (value.statuses) {
                        for (const status of value.statuses) {
                            console.log(`[Webhook][Status] ID: ${status.id}, Status: ${status.status}, Errors: ${JSON.stringify(status.errors || [])}`);
                            await chatService.handleStatusUpdate(status.id, status.status);
                        }
                    }
                }
            }

            res.sendStatus(200);
        } catch (error) {
            console.error('[Webhook] Error processing webhook:', error);
            res.sendStatus(200); // Always return 200 to Meta
        }
    }
}

export const whatsAppWebhookHandler = new WhatsAppWebhookHandler();
