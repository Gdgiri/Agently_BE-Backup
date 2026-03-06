
import { chatRepository } from '../repositories/chatRepository';
import { contactRepository } from '../repositories/contactRepository';
import { eventBus, SystemEvents } from '../events/eventBus';

export class ChatService {
    async getConversations(tenantId: string) {
        const conversations = await chatRepository.findConversations(tenantId);
        return Promise.all(conversations.map(async (c) => {
            const unreadCount = await chatRepository.countUnread(c.id, tenantId);
            const transformed = this.transformConversation(c, unreadCount);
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

    private toPseudoBold(text: string): string {
        // Mathematical Sans-Serif Bold offsets
        // A-Z: 0x1D5D4, a-z: 0x1D5EE, 0-9: 0x1D7EC
        const boldChars: Record<string, string> = {};

        // Populate A-Z
        for (let i = 0; i < 26; i++) {
            boldChars[String.fromCharCode(65 + i)] = String.fromCodePoint(0x1D5D4 + i);
            boldChars[String.fromCharCode(97 + i)] = String.fromCodePoint(0x1D5EE + i);
        }
        // Populate 0-9
        for (let i = 0; i < 10; i++) {
            boldChars[String.fromCharCode(48 + i)] = String.fromCodePoint(0x1D7EC + i);
        }

        return text.split('').map(char => boldChars[char] || char).join('');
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

    private formatMessageForChannel(text: string, channel: string): string {
        if (!text) return '';

        let formatted = text;

        // 1. Common fix for lists: Use professional bullet points (•) for everyone
        // Replace * or - at start of line or after newline with •
        // Handles optional spaces and ensures it works on different environments
        formatted = formatted.replace(/^[\s]*[\*\-][\s]*/gm, '• ');

        if (channel === 'WHATSAPP') {
            // WhatsApp uses * for bold, _ for italics
            // Convert standard markdown **bold** to *bold*
            formatted = formatted.replace(/\*\*(.*?)\*\*/g, '*$1*');
            // __italic__ is already standard in some places, but let's ensure it's _italic_
            formatted = formatted.replace(/__(.*?)__/g, '_$1_');
            // Convert markdown headers # to bold
            formatted = formatted.replace(/^#+\s*(.*)$/gm, '*$1*');
        } else if (channel === 'FACEBOOK' || channel === 'INSTAGRAM') {
            // Use Pseudo-bold for **bold** text
            formatted = formatted.replace(/\*\*(.*?)\*\*/g, (_, p1) => this.toPseudoBold(p1));
            formatted = formatted.replace(/__(.*?)__/g, (_, p1) => this.toPseudoBold(p1));

            // Convert markdown headers # to pseudo-bold
            formatted = formatted.replace(/^#+\s*(.*)$/gm, (_, p1) => this.toPseudoBold(p1));
        }

        return formatted;
    }

    private convertInteractiveToText(content: string, type: string, options: any): string {
        let text = content;
        const optionsList: string[] = [];

        if (type === 'INTERACTIVE_BUTTON' && options.buttons) {
            options.buttons.forEach((btn: any, index: number) => {
                optionsList.push(`${index + 1} - ${btn.title || btn.label}`);
            });
        } else if (type === 'INTERACTIVE_LIST' && options.sections) {
            let count = 1;
            options.sections.forEach((section: any) => {
                section.rows?.forEach((row: any) => {
                    optionsList.push(`${count++} - ${row.title}`);
                });
            });
        } else if (type === 'INTERACTIVE_CTA' && options.buttonLabel) {
            optionsList.push(`- ${options.buttonLabel}: ${options.url}`);
        }

        if (optionsList.length > 0) {
            text += `\n\nReply with:\n${optionsList.join('\n')}`;
        }

        return text;
    }

    async sendMessage(conversationId: string, content: string, type: string, tenantId: string, options?: any) {
        let channel = options?.channel;
        let recipientId = options?.recipientId;

        if (!channel || !recipientId) {
            const conv = await chatRepository.findConversationById(conversationId, tenantId);
            channel = channel || conv?.channel || 'WHATSAPP';
            recipientId = recipientId || conv?.contact?.phoneNumber || conv?.contact?.instagramId;
        }

        const normalizedType = type.toUpperCase();
        let finalContent = content;
        let finalType = normalizedType;

        if (channel === 'INSTAGRAM') {
            if (['INTERACTIVE_BUTTON', 'INTERACTIVE_LIST', 'INTERACTIVE_CTA'].includes(normalizedType)) {
                finalContent = this.convertInteractiveToText(content, normalizedType, options);
                finalType = 'TEXT';
            }
        }

        const message = await chatRepository.createMessage({
            conversationId,
            tenantId,
            senderId: options?.senderId,
            content: finalContent,
            type: finalType,
            mediaUrl: options?.mediaUrl,
            direction: 'OUTBOUND',
            channel
        });

        const transformed = this.transformMessage(message);

        try {
            const prisma = (await import('../config/database')).default;
            const tenant = await prisma.tenant.findUnique({
                where: { id: tenantId }
            });

            if (channel === 'WHATSAPP' && tenant?.phoneNumberId && tenant?.accessToken) {
                const { MetaService } = await import('../integrations/MetaService');
                const meta = new MetaService(tenant.accessToken, tenant.phoneNumberId);
                const apiContent = this.formatMessageForChannel(finalContent, 'WHATSAPP');

                if (recipientId) {
                    let result;
                    if (finalType === 'TEXT') {
                        result = await meta.sendMessage(recipientId, apiContent);
                    } else if (finalType === 'INTERACTIVE_BUTTON') {
                        result = await meta.sendInteractiveButtons(recipientId, {
                            body: apiContent,
                            buttons: options.buttons,
                            header: options.header,
                            footer: options.footer,
                            mediaUrl: options.mediaUrl,
                            headerType: options.headerType
                        });
                    } else if (finalType === 'INTERACTIVE_LIST') {
                        result = await meta.sendInteractiveList(recipientId, {
                            body: apiContent,
                            buttonName: options.buttonName,
                            sections: options.sections,
                            header: options.header,
                            footer: options.footer,
                            mediaUrl: options.mediaUrl,
                            headerType: options.headerType
                        });
                    } else if (finalType === 'INTERACTIVE_CTA') {
                        result = await meta.sendInteractiveCTA(recipientId, {
                            body: apiContent,
                            buttonLabel: options.buttonLabel,
                            url: options.url,
                            header: options.header,
                            footer: options.footer,
                            mediaUrl: options.mediaUrl,
                            headerType: options.headerType
                        });
                    } else if (finalType === 'TEMPLATE') {
                        result = await meta.sendTemplate(recipientId, options.templateName, options.languageCode || 'en_US', options.components || []);
                    } else if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(finalType)) {
                        result = await meta.sendMedia(recipientId, finalType.toLowerCase() as any, options.mediaUrl, apiContent);
                    }

                    if (result?.messages?.[0]?.id) {
                        await chatRepository.updateMessageMetaId(message.id, result.messages[0].id);
                    }
                }
            } else if (channel === 'INSTAGRAM' && tenant?.instagramAccessToken) {
                const { instagramService } = await import('./instagram.service');

                // Resolve IDs - Handle potential swapping or missing fields
                const pageIdFromDb = (tenant as any).instagramPageId;
                const businessIdFromDb = (tenant as any).instagramBusinessId;

                console.log(`[ChatService] Instagram Send Routing: PageID=${pageIdFromDb}, BusinessID=${businessIdFromDb}`);

                // CRITICAL SMART ROUTING:
                // Facebook Page IDs are the actual sending endpoints.
                // Instagram Business IDs (start with 1784) are the webhook sources.
                // If PageID starts with 1784, it's actually the Business ID.
                let sendPageId = pageIdFromDb;
                if (sendPageId?.startsWith('1784')) {
                    if (businessIdFromDb && !businessIdFromDb.startsWith('1784')) {
                        console.log(`[ChatService] 🔄 Auto-Correcting: Using ${businessIdFromDb} for sending (it is not a 1784 Business ID).`);
                        sendPageId = businessIdFromDb;
                    }
                } else if (!sendPageId && businessIdFromDb && !businessIdFromDb.startsWith('1784')) {
                    sendPageId = businessIdFromDb;
                }

                if (!sendPageId) {
                    throw new Error("Missing correct Facebook Page ID for sending to Instagram.");
                }

                const igContent = this.formatMessageForChannel(finalContent, 'INSTAGRAM');
                const result: any = await instagramService.sendMessage(
                    tenant.instagramAccessToken!,
                    sendPageId,
                    recipientId,
                    igContent,
                    { ...options, type: finalType }
                );

                if (result.success && result.data?.message_id) {
                    console.log(`[ChatService] Instagram Send SUCCESS:`, result.data);
                    await chatRepository.updateMessageMetaId(message.id, result.data.message_id);
                } else if (!result.success) {
                    console.error(`[ChatService] Instagram Send FAILED:`, result.error);
                    throw new Error(result.error || "Instagram API returned failure without error message");
                }
            } else if (channel === 'FACEBOOK' && tenant?.facebookAccessToken && tenant?.facebookPageId) {
                const { facebookService } = await import('./facebook.service');
                const fbContent = this.formatMessageForChannel(finalContent, 'FACEBOOK');
                const result: any = await facebookService.sendMessage(
                    tenant.facebookAccessToken as string,
                    tenant.facebookPageId!,
                    recipientId,
                    fbContent,
                    { ...options, type: finalType }
                );

                if (result.success && result.data?.message_id) {
                    console.log(`[ChatService] Facebook Send SUCCESS:`, result.data);
                    await chatRepository.updateMessageMetaId(message.id, result.data.message_id);
                } else if (!result.success) {
                    console.error(`[ChatService] Facebook Send FAILED:`, result.error);
                    throw new Error(result.error || "Facebook API returned failure without error message");
                }
            }
        } catch (error: any) {
            console.error(`[ChatService] Failed to send ${channel} message:`, error.response?.data || error.message);
            await chatRepository.updateMessageStatus(message.id, 'FAILED', true);
        }

        eventBus.emitSystemEvent(SystemEvents.MESSAGE_RECEIVED, tenantId, {
            ...transformed,
            conversationId,
        });

        return transformed;
    }

    async handleInboundMessage(wabaId: string, from: string, messageBody: string, metaMessageId: string, interactiveData: any = {}) {
        const prisma = (await import('../config/database')).default;
        const tenant = await prisma.tenant.findUnique({ where: { wabaId } });
        if (!tenant) return;

        const contact = await contactRepository.upsert(from, tenant.id);
        const conversation = await chatRepository.findOrCreateConversation(contact.id, tenant.id);
        const message = await chatRepository.createMessage({
            conversationId: conversation.id,
            tenantId: tenant.id,
            content: messageBody,
            type: 'TEXT',
            direction: 'INBOUND',
            metaMessageId,
        });

        eventBus.emitSystemEvent(SystemEvents.MESSAGE_RECEIVED, tenant.id, {
            ...this.transformMessage(message),
            contactId: contact.id,
            ...interactiveData
        });

        return message;
    }

    async handleInboundInstagramMessage(pageId: string, from: string, messageBody: string, metaMessageId: string, options?: { buttonId?: string; type?: string; mediaUrl?: string }) {
        const prisma = (await import('../config/database')).default;
        const tenant = await (prisma.tenant as any).findFirst({
            where: {
                OR: [
                    { instagramBusinessId: pageId },
                    { instagramPageId: pageId }
                ]
            }
        });
        if (!tenant) return;

        let contact = await contactRepository.upsertByInstagram(from, tenant.id);

        const { instagramService } = await import('./instagram.service');
        const profile = await instagramService.getUserProfile(tenant.instagramAccessToken!, from);

        if (profile.success) {
            const profileData = profile.data;
            contact = await contactRepository.upsertByInstagram(
                from,
                tenant.id,
                profileData.name || profileData.username || contact.name,
                profileData.profile_pic
            );
        }

        const conversation = await chatRepository.findOrCreateConversation(contact.id, tenant.id, 'INSTAGRAM');
        const message = await chatRepository.createMessage({
            conversationId: conversation.id,
            tenantId: tenant.id,
            content: messageBody,
            type: (options?.type as any) || 'TEXT',
            mediaUrl: options?.mediaUrl,
            direction: 'INBOUND',
            channel: 'INSTAGRAM',
            metaMessageId,
            buttonId: options?.buttonId,
        });

        const eventPayload = {
            ...this.transformMessage(message),
            contactId: contact.id,
            buttonId: options?.buttonId,
        };

        eventBus.emitSystemEvent(SystemEvents.MESSAGE_RECEIVED, tenant.id, eventPayload);
        return message;
    }

    async handleInboundFacebookMessage(pageId: string, from: string, messageBody: string, metaMessageId: string, options?: { buttonId?: string; type?: string; tenantId?: string; mediaUrl?: string }) {
        const prisma = (await import('../config/database')).default;

        let tenant;
        if (options?.tenantId) {
            tenant = await prisma.tenant.findUnique({ where: { id: options.tenantId } });
        }

        if (!tenant) {
            tenant = await (prisma.tenant as any).findFirst({
                where: { facebookPageId: pageId }
            });
        }

        if (!tenant) {
            console.warn(`[ChatService] No tenant found for Page ID ${pageId} ${options?.tenantId ? `or Tenant ID ${options.tenantId}` : ''}`);
            return;
        }

        let contact = await contactRepository.upsertByInstagram(from, tenant.id); // Reuse Instagram contact logic for Meta platform IDs

        const { facebookService } = await import('./facebook.service');
        const profile = await facebookService.getUserProfile((tenant.facebookAccessToken as string) || '', from as string);

        if (profile.success) {
            const profileData = profile.data;
            contact = await contactRepository.upsertByInstagram(
                from,
                tenant.id,
                `${profileData.first_name || ''} ${profileData.last_name || ''}`.trim() || contact.name || undefined,
                profileData.profile_pic || undefined
            );
        }

        const conversation = await chatRepository.findOrCreateConversation(contact.id, tenant.id, 'FACEBOOK');
        const message = await chatRepository.createMessage({
            conversationId: conversation.id,
            tenantId: tenant.id,
            content: messageBody,
            type: (options?.type as any) || 'TEXT',
            mediaUrl: options?.mediaUrl,
            direction: 'INBOUND',
            channel: 'FACEBOOK',
            metaMessageId,
            buttonId: options?.buttonId,
        });

        const eventPayload = {
            ...this.transformMessage(message),
            contactId: contact.id,
            buttonId: options?.buttonId,
        };

        eventBus.emitSystemEvent(SystemEvents.MESSAGE_RECEIVED, tenant.id, eventPayload);
        return message;
    }

    async handleStatusUpdate(metaMessageId: string, status: string, errors?: any[]) {
        const statusMap: Record<string, string> = {
            sent: 'SENT', delivered: 'DELIVERED', read: 'READ', failed: 'FAILED',
        };
        const mappedStatus = (statusMap[status] || status).toUpperCase();

        try {
            await chatRepository.updateMessageStatus(metaMessageId, mappedStatus);
            const { campaignService } = await import('./campaignService');
            await campaignService.handleStatusUpdate(metaMessageId, mappedStatus);
        } catch (err) { }
    }
}

export const chatService = new ChatService();
