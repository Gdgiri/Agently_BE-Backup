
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
            // console.log(`[Webhook] Raw body received:`, JSON.stringify(body).substring(0, 100));

            if (body.object !== 'whatsapp_business_account') {
                return res.sendStatus(404);
            }

            // 💡 Process in background to respond to Meta immediately and avoid timeouts
            // Meta expects a 200 OK within a few seconds.
            setImmediate(async () => {
                try {
                    for (const entry of body.entry) {
                        for (const change of entry.changes) {
                            if (change.field !== 'messages') continue;
                            const value = change.value;

                            if (value.messages) {
                                for (const message of value.messages) {
                                    const from = message.from;

                                    // 💡 PROTECTION: Ignore if WABA ID is sender (echo)
                                    if (from === entry.id) {
                                        continue;
                                    }
                                    let content = '';

                                    let interactiveData: any = {};
                                    if (message.type === 'interactive') {
                                        const interactive = message.interactive;
                                        if (interactive.type === 'button_reply') {
                                            content = interactive.button_reply.title || interactive.button_reply.id;
                                            interactiveData = { buttonId: interactive.button_reply.id };
                                        } else if (interactive.type === 'list_reply') {
                                            content = interactive.list_reply.title || interactive.list_reply.id;
                                            interactiveData = { buttonId: interactive.list_reply.id };
                                        } else if (interactive.type === 'nfm_reply') {
                                            const responseJson = JSON.parse(interactive.nfm_reply.response_json);
                                            content = `[Flow Response] ${JSON.stringify(responseJson)}`;
                                        }
                                    } else {
                                        content = message.caption || message.text?.body || '[Media]';
                                    }

                                    const metaMessageId = message.id;
                                    const wabaId = entry.id;
                                    const contextId = message.context?.id || null;

                                    // console.log(`[Webhook] Processing background message: type=${message.type}, content="${content}"`);
                                    await chatService.handleInboundMessage(wabaId, from, content, metaMessageId, { ...interactiveData, contextId });
                                }
                            }

                            if (value.statuses) {
                                for (const status of value.statuses) {
                                    await chatService.handleStatusUpdate(status.id, status.status, status.errors);
                                }
                            }
                        }
                    }
                } catch (err) {
                    console.error('[Webhook] Background processing error:', err);
                }
            });

            res.sendStatus(200);
        } catch (error) {
            console.error('[Webhook] Error processing webhook:', error);
            res.sendStatus(200); // Always return 200 to Meta
        }
    }
}

export const whatsAppWebhookHandler = new WhatsAppWebhookHandler();
