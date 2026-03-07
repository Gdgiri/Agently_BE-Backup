import { Request, Response } from 'express';
import { chatService } from '../services/chatService';
import { metaConfig } from '../config';

export class InstagramWebhookHandler {
    // GET /webhooks/instagram — Meta Verification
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
                if (tenant?.instagramVerifyToken) {
                    expectedToken = tenant.instagramVerifyToken;
                }
            } catch (error) {
                console.error('[InstagramWebhook] Error looking up tenant verify token:', error);
            }
        }

        if (mode === 'subscribe' && token === expectedToken) {
            console.log(`[InstagramWebhook] Verification successful ${tenantId ? `for tenant ${tenantId}` : '(global)'}`);
            return res.status(200).send(challenge);
        }

        console.warn(`[InstagramWebhook] Verification failed. Expected: ${expectedToken}, Got: ${token}`);
        return res.sendStatus(403);
    }

    // POST /webhooks/instagram — Inbound Messages & Status Updates
    async receive(req: Request, res: Response) {
        try {
            const body = req.body;
            // console.log(`[InstagramWebhook] Raw body received:`, JSON.stringify(body).substring(0, 100));

            // DEBUG LOGGING
            try {
                const fs = await import('fs');
                const path = await import('path');
                const logPath = path.join(process.cwd(), 'ig_webhook_debug.log');
                fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${JSON.stringify(body)}\n`);
            } catch (e) {
                console.error('Failed to write debug log:', e);
            }

            if (body.object !== 'instagram') {
                return res.sendStatus(404);
            }

            // Process in background
            setImmediate(async () => {
                try {
                    for (const entry of body.entry) {
                        const pageId = entry.id;

                        if (entry.messaging) {
                            for (const messaging of entry.messaging) {
                                const from = messaging.sender.id;

                                // 💡 IGNORE ECHOS: If sender is the page itself, skip
                                if (from === pageId || messaging.message?.is_echo) {
                                    // console.log(`[InstagramWebhook] 🤫 Ignoring echo message from ${from}`);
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
                                    // Skip other types (e.g., sticker, echo, etc.)
                                    continue;
                                }

                                // console.log(`[InstagramWebhook] Incoming message for pageId=${pageId} from=${from} type=${type}`);

                                const prisma = (await import('../config/database')).default;
                                const tenant = await prisma.tenant.findFirst({
                                    where: {
                                        OR: [
                                            { instagramBusinessId: pageId },
                                            { instagramPageId: pageId }
                                        ]
                                    }
                                });

                                if (tenant) {
                                    await (chatService as any).handleInboundInstagramMessage(pageId, from, content, metaMessageId, { buttonId, type });
                                } else {
                                    console.error(`[InstagramWebhook] No tenant found for Page ID: ${pageId}`);
                                }
                            }
                        }
                    }
                } catch (err) {
                    console.error('[InstagramWebhook] Background processing error:', err);
                }
            });

            res.sendStatus(200);
        } catch (error) {
            console.error('[InstagramWebhook] Error processing webhook:', error);
            res.sendStatus(200);
        }
    }
}

export const instagramWebhookHandler = new InstagramWebhookHandler();
