
import { chatRepository } from '../repositories/chatRepository';
import { contactRepository } from '../repositories/contactRepository';
import { eventBus, SystemEvents } from '../events/eventBus';

export class ChatService {
    async getConversations(tenantId: string) {
        const conversations = await chatRepository.findConversations(tenantId);
        return Promise.all(conversations.map(async (c) => {
            const unreadCount = await chatRepository.countUnread(c.id, tenantId);
            const transformed = this.transformConversation(c, unreadCount);
            // console.log(`[ChatService] Transformed Conversation ${c.id} tags:`, transformed.tags);
            return transformed;
        }));
    }

    async getConversationById(id: string, tenantId: string) {
        const conv = await chatRepository.findConversationById(id, tenantId);
        if (!conv) return null;
        const unreadCount = await chatRepository.countUnread(conv.id, tenantId);
        return this.transformConversation(conv, unreadCount);
    }

    async getMessages(conversationId: string, tenantId: string) {
        const messages = await chatRepository.findMessages(conversationId, tenantId);
        return messages.map(m => this.transformMessage(m));
    }

    async markAsRead(conversationId: string, tenantId: string) {
        return chatRepository.markMessagesAsRead(conversationId, tenantId);
    }

    private transformConversation(c: any, unreadCount: number = 0) {
        const tags = c.contact?.tags?.map((ct: any) => ct.tag?.name) || [];
        return {
            ...c,
            updatedAt: c.lastMessageAt,
            status: c.status?.toLowerCase() || 'open',
            unreadCount,
            tags,
            contact: {
                ...c.contact,
                phone: c.contact.phoneNumber,
                tags
            },
            lastMessage: c.messages?.[0] ? this.transformMessage(c.messages[0]) : null,
            messages: c.messages ? c.messages.map((m: any) => this.transformMessage(m)) : []
        };
    }

    private transformMessage(m: any) {
        return {
            ...m,
            text: m.content,
            direction: m.direction?.toLowerCase(),
            status: m.status?.toLowerCase(),
            type: m.type?.toLowerCase(),
            channel: m.channel || 'WHATSAPP',
            timestamp: m.createdAt
        };
    }

    async sendMessage(conversationId: string, content: string, type: string, tenantId: string, options?: any) {
        // 0. Resolve channel from conversation if not provided
        let channel = options?.channel;
        let recipientId = options?.recipientId;

        if (!channel || !recipientId) {
            const conv = await chatRepository.findConversationById(conversationId, tenantId);
            channel = channel || conv?.channel || 'WHATSAPP';
            recipientId = recipientId || conv?.contact?.phoneNumber || conv?.contact?.instagramId;
        }

        // 1. Create message record locally
        const message = await chatRepository.createMessage({
            conversationId,
            tenantId,
            senderId: options?.senderId,
            content,
            type,
            direction: 'OUTBOUND',
            channel
        });

        const transformed = this.transformMessage(message);

        // 2. Route based on channel
        try {
            const prisma = (await import('../config/database')).default;
            const tenant = await prisma.tenant.findUnique({
                where: { id: tenantId }
            });

            if (channel === 'WHATSAPP' && tenant?.phoneNumberId && tenant?.accessToken) {
                const { MetaService } = await import('../integrations/MetaService');
                const meta = new MetaService(tenant.accessToken, tenant.phoneNumberId);

                if (recipientId) {
                    let result;
                    if (type === 'TEXT') {
                        result = await meta.sendMessage(recipientId, content);
                    } else if (type === 'INTERACTIVE_BUTTON') {
                        result = await meta.sendInteractiveButtons(recipientId, {
                            body: content,
                            buttons: options.buttons,
                            header: options.header,
                            footer: options.footer,
                            mediaUrl: options.mediaUrl,
                            headerType: options.headerType
                        });
                    } else if (type === 'INTERACTIVE_LIST') {
                        result = await meta.sendInteractiveList(recipientId, {
                            body: content,
                            buttonName: options.buttonName,
                            sections: options.sections,
                            header: options.header,
                            footer: options.footer,
                            mediaUrl: options.mediaUrl,
                            headerType: options.headerType
                        });
                    } else if (type === 'INTERACTIVE_CTA') {
                        result = await meta.sendInteractiveCTA(recipientId, {
                            body: content,
                            buttonLabel: options.buttonLabel,
                            url: options.url,
                            header: options.header,
                            footer: options.footer,
                            mediaUrl: options.mediaUrl,
                            headerType: options.headerType
                        });
                    } else if (type === 'TEMPLATE') {
                        result = await meta.sendTemplate(recipientId, options.templateName, options.languageCode || 'en_US', options.components || []);
                    } else if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(type)) {
                        result = await meta.sendMedia(recipientId, type.toLowerCase() as any, options.mediaUrl, content);
                    }

                    if (result?.messages?.[0]?.id) {
                        await chatRepository.updateMessageMetaId(message.id, result.messages[0].id);
                    }
                }
            } else if (channel === 'INSTAGRAM' && tenant?.instagramPageId && tenant?.instagramAccessToken) {
                const { instagramService } = await import('./instagram.service');
                const result: any = await instagramService.sendMessage(
                    tenant.instagramAccessToken,
                    tenant.instagramPageId,
                    recipientId,
                    content,
                    options
                );

                if (result.success && result.data?.message_id) {
                    await chatRepository.updateMessageMetaId(message.id, result.data.message_id);
                }
            }
        } catch (error: any) {
            console.error(`[ChatService] Failed to send ${channel} message:`, error.response?.data || error.message);
            await chatRepository.updateMessageStatus(message.id, 'FAILED', true);
        }

        // 3. Emit for real-time UI
        eventBus.emitSystemEvent(SystemEvents.MESSAGE_RECEIVED, tenantId, {
            ...transformed,
            conversationId,
        });

        return transformed;
    }

    async handleInboundMessage(wabaId: string, from: string, messageBody: string, metaMessageId: string, interactiveData: any = {}) {
        console.log(`[ChatService] Incoming message: from=${from}, wabaId=${wabaId}, body="${messageBody}"`);

        // Resolve tenant by wabaId
        const prisma = (await import('../config/database')).default;
        const tenant = await prisma.tenant.findUnique({ where: { wabaId } });
        if (!tenant) {
            console.error(`[ChatService] ❌ No tenant found for WABA ID: ${wabaId}`);
            return;
        }

        console.log(`[ChatService] Identified tenant: ${tenant.name} (${tenant.id})`);

        // Upsert contact
        const contact = await contactRepository.upsert(from, tenant.id);
        console.log(`[ChatService] Contact ready: ${contact.phoneNumber} (${contact.id})`);

        // Get or create conversation
        const conversation = await chatRepository.findOrCreateConversation(contact.id, tenant.id);
        console.log(`[ChatService] Conversation active: ${conversation.id}`);

        // Store message
        const message = await chatRepository.createMessage({
            conversationId: conversation.id,
            tenantId: tenant.id,
            content: messageBody,
            type: 'TEXT',
            direction: 'INBOUND',
            metaMessageId,
        });

        console.log(`[ChatService] Message stored: ${message.id}`);

        // Emit event for real-time UI
        const eventPayload = {
            ...this.transformMessage(message),
            contactId: contact.id,
            ...interactiveData
        };

        console.log(`[ChatService] Emitting MESSAGE_RECEIVED to EventBus for tenant ${tenant.id}`);
        eventBus.emitSystemEvent(SystemEvents.MESSAGE_RECEIVED, tenant.id, eventPayload);

        return message;
    }

    async handleInboundInstagramMessage(pageId: string, from: string, messageBody: string, metaMessageId: string, options?: { buttonId?: string; type?: string }) {
        console.log(`[ChatService] Incoming Instagram message: from=${from}, pageId=${pageId}, body="${messageBody}", type=${options?.type}`);

        // Resolve tenant by instagramPageId
        const prisma = (await import('../config/database')).default;
        const tenant = await prisma.tenant.findUnique({ where: { instagramPageId: pageId } });
        if (!tenant) {
            console.error(`[ChatService] ❌ No tenant found for Instagram Page ID: ${pageId}`);
            return;
        }

        // Upsert contact (using Instagram ID)
        let contact = await contactRepository.upsertByInstagram(from, tenant.id);

        // Capture Name if missing or if user says "hi/hello"
        const isGreeting = messageBody.toLowerCase().match(/^(hi|hello|hey|hola|namaste)$/i);
        if (!contact.name || isGreeting) {
            console.log(`[ChatService] Fetching IG profile for ${from} (Reason: ${!contact.name ? 'Missing Name' : 'Greeting Detected'})`);
            const { instagramService } = await import('./instagram.service');
            const profile = await instagramService.getUserProfile(tenant.instagramAccessToken!, from);
            if (profile.success && profile.data.name) {
                contact = await contactRepository.upsertByInstagram(from, tenant.id, profile.data.name);
                console.log(`[ChatService] Updated IG contact name to: ${profile.data.name}`);
            }
        }

        // Get or create conversation (explicitly for INSTAGRAM channel)
        const conversation = await chatRepository.findOrCreateConversation(contact.id, tenant.id, 'INSTAGRAM');

        // Store message
        const message = await chatRepository.createMessage({
            conversationId: conversation.id,
            tenantId: tenant.id,
            content: messageBody,
            type: (options?.type as any) || 'TEXT',
            direction: 'INBOUND',
            channel: 'INSTAGRAM',
            metaMessageId,
            buttonId: options?.buttonId,
        });

        // Emit event for real-time UI and Flow Processor
        const eventPayload = {
            ...this.transformMessage(message),
            contactId: contact.id,
            buttonId: options?.buttonId, // Ensure buttonId is at top level for FlowExecutor
        };

        console.log(`[ChatService] Emitting IG MESSAGE_RECEIVED to EventBus for tenant ${tenant.id}`);
        eventBus.emitSystemEvent(SystemEvents.MESSAGE_RECEIVED, tenant.id, eventPayload);

        return message;
    }

    async handleStatusUpdate(metaMessageId: string, status: string, errors?: any[]) {
        if (status === 'failed' || (errors && errors.length > 0)) {
            console.error(`[ChatService] ❌ Message ${metaMessageId} FAILED delivery:`, JSON.stringify(errors || [], null, 2));
        }

        console.log(`[ChatService] Incoming status update: wamid=${metaMessageId}, status=${status}`);

        const statusMap: Record<string, string> = {
            sent: 'SENT',
            delivered: 'DELIVERED',
            read: 'READ',
            failed: 'FAILED',
        };
        const mappedStatus = (statusMap[status] || status).toUpperCase();

        // 1. Update local message history (if it exists)
        try {
            const updateCount = await chatRepository.updateMessageStatus(metaMessageId, mappedStatus);
            console.log(`[ChatService] Local message status updated for ${metaMessageId} to ${mappedStatus}. Rows affected: ${JSON.stringify(updateCount)}`);
        } catch (err) {
            console.error(`[ChatService] ⚠️ Failed to update local message status for ${metaMessageId}:`, err);
        }

        // 2. Crucial: Update campaign metrics
        try {
            console.log(`[ChatService] Forwarding status ${mappedStatus} to CampaignService for ${metaMessageId}`);
            const { campaignService } = await import('./campaignService');
            await campaignService.handleStatusUpdate(metaMessageId, mappedStatus);
        } catch (err) {
            console.error(`[ChatService] ❌ Failed to update campaign metrics for ${metaMessageId}:`, err);
        }
    }
}

export const chatService = new ChatService();
