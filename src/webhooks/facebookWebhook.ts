import { Request, Response } from 'express';
import { chatService } from '../services/chatService';
import { metaConfig } from '../config';

export class FacebookWebhookHandler {
    // GET /webhooks/facebook — Meta Verification
    async verify(req: Request, res: Response) {
        // console.log(`[FacebookWebhook] 🛡️ Incoming VERIFY request to ${req.originalUrl}`);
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
                if (tenant?.facebookVerifyToken) {
                    expectedToken = tenant.facebookVerifyToken;
                }
            } catch (error) {
                console.error('[FacebookWebhook] Error looking up tenant verify token:', error);
            }
        }

        if (mode === 'subscribe' && token === expectedToken) {
            console.log(`[FacebookWebhook] Verification successful ${tenantId ? `for tenant ${tenantId}` : '(global)'}`);
            return res.status(200).send(challenge);
        }

        console.warn(`[FacebookWebhook] Verification failed. Expected: ${expectedToken}, Got: ${token}`);
        return res.sendStatus(403);
    }

    // POST /webhooks/facebook — Inbound Messages & Status Updates
    async receive(req: Request, res: Response) {
        // console.log(`[FacebookWebhook] 📥 Incoming POST request to ${req.originalUrl}`);
        try {
            const body = req.body;
            // console.log(`[FacebookWebhook] Raw body received:`, JSON.stringify(body).substring(0, 200));

            if (body.object !== 'page') {
                return res.sendStatus(404);
            }

            // Process in background
            const { tenantId } = req.params;
            setImmediate(async () => {
                try {
                    if (!body.entry || !Array.isArray(body.entry)) {
                        // console.log(`[FacebookWebhook] ℹ️ Skipping processing: No entry array found in body.`);
                        return;
                    }

                    for (const entry of body.entry) {
                        const pageId = entry.id;

                        if (entry.messaging) {
                            for (const messaging of entry.messaging) {
                                const from = messaging.sender.id;

                                // IGNORE ECHOS
                                if (from === pageId || messaging.message?.is_echo) {
                                    continue;
                                }

                                // Handle Delivery/Read Receipts
                                if (messaging.delivery || messaging.read) {
                                    const metaMessageId = messaging.delivery?.mids?.[0] || messaging.read?.mids?.[0];
                                    if (metaMessageId) {
                                        const status = messaging.delivery ? 'delivered' : 'read';
                                        await chatService.handleStatusUpdate(metaMessageId, status);
                                    }
                                    continue;
                                }

                                // Handle Messages/Postbacks
                                let metaMessageId = messaging.message?.mid;
                                let content = messaging.message?.text || '';
                                let buttonId = '';
                                let type = 'TEXT';
                                let mediaUrl = '';

                                if (messaging.postback) {
                                    buttonId = messaging.postback.payload;
                                    content = messaging.postback.title;
                                    type = 'BUTTON_REPLY';
                                } else if (messaging.message?.quick_reply) {
                                    buttonId = messaging.message.quick_reply.payload;
                                    content = messaging.message.text;
                                    type = 'BUTTON_REPLY';
                                } else if (messaging.message) {
                                    if (messaging.message.attachments) {
                                        const att = messaging.message.attachments[0];
                                        content = '[Media Attachment]';
                                        type = att.type.toUpperCase(); // IMAGE, VIDEO, etc
                                        mediaUrl = att.payload?.url || '';
                                    }
                                } else {
                                    continue;
                                }

                                // console.log(`[FacebookWebhook] Incoming message for pageId=${pageId} from=${from} tenantId=${tenantId || 'unknown'} type=${type}`);
                                await chatService.handleInboundFacebookMessage(pageId, from, content, metaMessageId, { buttonId, type, tenantId, mediaUrl });
                            }
                        }
                    }
                } catch (err) {
                    console.error('[FacebookWebhook] Background processing error:', err);
                }
            });

            res.sendStatus(200);
        } catch (error) {
            console.error('[FacebookWebhook] Error processing webhook:', error);
            res.sendStatus(200);
        }
    }
}

export const facebookWebhookHandler = new FacebookWebhookHandler();
