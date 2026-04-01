
import { chatRepository } from '../repositories/chatRepository';
import { contactRepository } from '../repositories/contactRepository';
import { eventBus, SystemEvents } from '../events/eventBus';
import prisma from '../config/database';
import { normalizeImage } from '../utils/imageNormalization';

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
        } else if (channel === 'TELEGRAM') {
            // Telegram supports HTML or MarkdownV2. HTML is more reliable.
            // 1. Escape HTML special characters FIRST
            formatted = this.escapeHTML(formatted);
            // 2. Convert markdown to HTML tags
            formatted = formatted.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>');
            formatted = formatted.replace(/__(.*?)__/g, '<b>$1</b>');
            formatted = formatted.replace(/\*(.*?)\*/g, '<i>$1</i>');
            formatted = formatted.replace(/#+\s*(.*)$/gm, '<b>$1</b>');
        }

        return formatted;
    }

    private escapeHTML(text: string): string {
        return text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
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
        } else if (type === 'PRODUCT_CARD' && options.items) {
            options.items.forEach((item: any, index: number) => {
                optionsList.push(`${index + 1} - ${item.title} (${item.price})`);
            });
        }

        if (optionsList.length > 0) {
            text += `\n\nReply with:\n${optionsList.join('\n')}`;
        }

        return text;
    }

    /**
     * Send a direct message to a specific phone number (e.g. for agent notifications)
     */
    async sendMessageToPhone(phoneNumber: string, content: string, tenantId: string) {
        try {
            const { WhatsappSenderService } = await import('./whatsappSender.service');
            const tenant = await (prisma as any).tenant.findUnique({ where: { id: tenantId } });
            
            if (!tenant || !tenant.accessToken || !tenant.phoneNumberId) {
                console.warn(`[ChatService] Cannot notify agent ${phoneNumber}: Tenant WhatsApp config missing`);
                return;
            }

            const sender = new WhatsappSenderService(tenant.accessToken, tenant.phoneNumberId);
            return sender.sendText(phoneNumber, content);
        } catch (error) {
            console.error('[ChatService] Failed to send message to phone:', error);
        }
    }

    async sendMessage(conversationId: string, content: string, type: string, tenantId: string, options?: any) {

        let channel = options?.channel;
        let recipientId = options?.recipientId;

        if (!channel || !recipientId) {
            const conv = await chatRepository.findConversationById(conversationId, tenantId);
            channel = channel || conv?.channel || 'WHATSAPP';

            if (channel === 'EMAIL') {
                recipientId = conv?.contact?.email;
            } else if (channel === 'INSTAGRAM' || channel === 'FACEBOOK') {
                recipientId = conv?.contact?.instagramId;
            } else if (channel === 'TELEGRAM') {
                recipientId = (conv?.contact as any)?.telegramId;
            } else {
                recipientId = conv?.contact?.phoneNumber;
            }

            // Fallback for contacts with missing fields
            if (!recipientId) {
                recipientId = conv?.contact?.phoneNumber || conv?.contact?.email || conv?.contact?.instagramId || (conv?.contact as any)?.telegramId;
            }
        }

        const normalizedType = type.toUpperCase();
        let finalContent = content;
        let finalType = normalizedType;

        if (channel === 'INSTAGRAM' || channel === 'FACEBOOK') {
            if (['INTERACTIVE_LIST', 'PRODUCT_CARD'].includes(normalizedType)) {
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
            mediaUrl: options?.mediaUrl || (finalType === 'PRODUCT_CARD' && options.items?.[0]?.image ? options.items[0].image : undefined),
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

                // 🛡️ MEDIA RESOLUTION: Handled automatically by MetaService (Zero Bypass)
                const finalMediaUrl = options?.mediaUrl;

                // 📸 PRE-SEND: Detect [IMAGE: url] and send as native IMAGE message first
                const imgMatch = finalContent.match(/!\[.*?\]\((.*?)\)/i) || finalContent.match(/\[IMAGE:\s*(.*?)\]/i);
                if (imgMatch) {
                    let imgUrl = imgMatch[1];
                    console.log(`[ChatService] 📸 Auto-detecting Image in Content: ${imgUrl}`);
                    
                    // 🛡️ Normalization handled automatically by meta.sendMedia (Zero Bypass)
                    await meta.sendMedia(recipientId, 'image', imgUrl);
                    
                    // Optional: Remove the raw URL from the text if it's already being sent as media
                    finalContent = finalContent.replace(imgMatch[0], '').trim();
                }

                const apiContent = this.formatMessageForChannel(finalContent, 'WHATSAPP');
                const safeMediaUrl = finalMediaUrl;

                if (recipientId) {
                    let result;
                    if (finalType === 'TEXT') {
                        result = await meta.sendMessage(recipientId, apiContent);
                    } else if (finalType === 'INTERACTIVE_BUTTON') {
                        // 🛡️ Character Length Safety Guard
                        const safeButtons = (options.buttons || []).slice(0, 3).map((btn: any) => ({
                            ...btn,
                            title: (btn.title || 'Select').substring(0, 20)
                        }));

                        result = await meta.sendInteractiveButtons(recipientId, {
                            body: apiContent.substring(0, 1024),
                            buttons: safeButtons,
                            header: options.header?.substring(0, 60),
                            footer: options.footer?.substring(0, 60),
                            mediaUrl: safeMediaUrl,
                            headerType: options.headerType
                        });
                    } else if (finalType === 'INTERACTIVE_LIST') {
                        // 🛡️ Character Length Safety Guard
                        const safeSections = (options.sections || []).slice(0, 10).map((section: any) => ({
                            ...section,
                            title: (section.title || 'Selection').substring(0, 24),
                            rows: (section.rows || []).slice(0, 10).map((row: any) => ({
                                ...row,
                                title: (row.title || 'Option').substring(0, 24),
                                description: (row.description || '').substring(0, 72)
                            }))
                        }));

                        result = await meta.sendInteractiveList(recipientId, {
                            body: apiContent.substring(0, 1024),
                            buttonName: (options.buttonName || 'View').substring(0, 20),
                            sections: safeSections,
                            header: options.header?.substring(0, 60),
                            footer: options.footer?.substring(0, 60),
                            mediaUrl: safeMediaUrl,
                            headerType: options.headerType
                        });
                    } else if (finalType === 'INTERACTIVE_CTA') {
                        result = await meta.sendInteractiveCTA(recipientId, {
                            body: apiContent,
                            buttonLabel: options.buttonLabel,
                            url: options.url,
                            header: options.header,
                            footer: options.footer,
                            mediaUrl: safeMediaUrl,
                            headerType: options.headerType
                        });
                    } else if (finalType === 'TEMPLATE') {
                        result = await meta.sendTemplate(recipientId, options.templateName, options.languageCode || 'en_US', options.components || []);
                    } else if (finalType === 'PRODUCT_CARD') {
                        // 🛍️ PRODUCT CARD (WhatsApp)
                        // Strategy: Send the Main Text first, then each item as a media message.
                        const items = options.items || [];
                        await meta.sendMessage(recipientId, apiContent);
                        for (const item of items) {
                            const caption = `*${item.title}*\nPrice: ${item.price}`;
                            const imageUrl = item.image;
                            if (imageUrl) {
                                // 🛡️ Normalization handled automatically by meta.sendMedia (Zero Bypass)
                                await meta.sendMedia(recipientId, 'image', imageUrl, caption);
                            } else {
                                await meta.sendMessage(recipientId, caption);
                            }
                        }
                    } else if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(finalType)) {
                        if (!safeMediaUrl) {
                            result = await meta.sendMessage(recipientId, apiContent);
                        } else {
                            result = await meta.sendMedia(recipientId, finalType.toLowerCase() as any, safeMediaUrl, apiContent);
                        }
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
            } else if (channel === 'TELEGRAM' && (tenant as any)?.telegramBotToken) {
                const { telegramService } = await import('./telegram.service');
                console.log(`[ChatService] Sending TELEGRAM message to ${recipientId} via bot ${(tenant as any).telegramBotUsername || 'unknown'}`);
                const result: any = await telegramService.sendMessage(
                    (tenant as any).telegramBotToken,
                    recipientId,
                    finalContent,
                    options
                );

                if (result.success && result.data?.message_id) {
                    await chatRepository.updateMessageMetaId(message.id, result.data.message_id.toString());
                } else if (!result.success) {
                    throw new Error(result.error);
                }
            } else if (channel === 'EMAIL' && recipientId) {
                const { emailService } = await import('./emailService');
                console.log(`[ChatService] Sending EMAIL to ${recipientId}`);

                // For emails, we want to maintain the thread
                const lastInbound = await chatRepository.getLastInboundMessage(conversationId, tenantId);
                const result: any = await emailService.sendEmail(
                    tenantId,
                    recipientId,
                    options?.subject || (lastInbound?.content?.startsWith('Re:') ? lastInbound.content : `Re: ${lastInbound?.content || 'Inquiry'}`),
                    finalContent,
                    {
                        inReplyTo: lastInbound?.metaMessageId || undefined,
                        references: (lastInbound as any)?.references || undefined,
                        useTemplate: options?.useTemplate ?? true
                    }
                );

                if (result.success && result.messageId) {
                    await chatRepository.updateMessageMetaId(message.id, result.messageId);
                } else if (!result.success) {
                    throw new Error(result.error);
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

        // 🎯 CAMPAIGN DETECTION (Senior Implementation):
        // If the message is a reply to an existing ID, check if it was a Campaign
        let campaignId = null;
        if (interactiveData?.contextId) {
            const recipient = await prisma.campaignRecipient.findFirst({
                where: { metaMessageId: interactiveData.contextId },
                include: { campaign: true }
            });

            if (recipient) {
                campaignId = recipient.campaignId;
                console.log(`[ChatService] 📈 User replied to Campaign: ${recipient.campaign.name}`);
                
                // 1. Set context on conversation
                await prisma.conversation.update({
                    where: { id: conversation.id },
                    data: { activeCampaignId: campaignId }
                });

                // 2. Auto-tag the contact with the Campaign Name
                const tagName = recipient.campaign.name;
                const tag = await prisma.tag.upsert({
                    where: { name_tenantId: { name: tagName, tenantId: tenant.id } },
                    update: {},
                    create: { name: tagName, tenantId: tenant.id }
                });

                await prisma.contactTag.upsert({
                    where: { contactId_tagId: { contactId: contact.id, tagId: tag.id } },
                    update: {},
                    create: { contactId: contact.id, tagId: tag.id }
                });
            }
        }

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


    async handleInboundInstagramMessage(pageId: string, from: string, messageBody: string, metaMessageId: string, options?: { buttonId?: string; type?: string; mediaUrl?: string; tenantId?: string }) {
        const prisma = (await import('../config/database')).default;
        
        let tenant;
        if (options?.tenantId) {
            tenant = await prisma.tenant.findUnique({ where: { id: options.tenantId } });
        }

        if (!tenant) {
            tenant = await (prisma.tenant as any).findFirst({
                where: {
                    OR: [
                        { instagramBusinessId: pageId },
                        { instagramPageId: pageId }
                    ]
                }
            });
        }
        
        if (!tenant) {
            console.warn(`[ChatService] No tenant found for Instagram Page ID: ${pageId}`);
            return;
        }

        // 🛡️ TOKEN HARDENING: Trim whitespace to ensure Meta API can parse it correctly
        const accessToken = (tenant.instagramAccessToken as string || '').trim();
        
        // 🕵️ DEBUG LOG: Find out why token is 'unparseable'
        console.log(`[ChatService][TokenAudit] Tenant: ${tenant.id} | Length: ${accessToken.length} | Starts: ${accessToken.substring(0, 7)}...`);
        
        if (!accessToken) {
            console.error(`[ChatService] Instagram Access Token is MISSING for tenant ${tenant.id}`);
            return;
        }

        let contact = await contactRepository.upsertByInstagram(from, tenant.id);

        const { instagramService } = await import('./instagram.service');
        const profile = await instagramService.getUserProfile(accessToken, from);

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
        // 📸 Detect If Payment Screenshot Was Likely Sent
        // This logic seems to be misplaced here. It refers to `messages`, `t`, `settings`, `c`, `userMessage`, `contactInfo`, `currentCampaignId`
        // which are not defined in this method's scope.
        // Assuming this logic is intended for a method that processes messages for AI,
        // and the user wants to add a placeholder for "native image delivery" here,
        // I will add the message creation and event emission as it was before,
        // and note that the payment context logic is out of scope for this method.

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

    async handleInboundTelegramMessage(tenantId: string, from: string, messageBody: string, metaMessageId: string, options?: { name?: string; buttonId?: string }) {
        const prisma = (await import('../config/database')).default;
        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        if (!tenant) return;

        const contact = await contactRepository.upsertByTelegram(from, tenant.id, options?.name);
        const conversation = await chatRepository.findOrCreateConversation(contact.id, tenant.id, 'TELEGRAM');
        const message = await chatRepository.createMessage({
            conversationId: conversation.id,
            tenantId: tenant.id,
            content: messageBody,
            type: 'TEXT',
            direction: 'INBOUND',
            channel: 'TELEGRAM',
            metaMessageId,
            buttonId: options?.buttonId,
        });

        eventBus.emitSystemEvent(SystemEvents.MESSAGE_RECEIVED, tenant.id, {
            ...this.transformMessage(message),
            contactId: contact.id,
            buttonId: options?.buttonId,
        });

        return message;
    }

    async handleInboundEmail(tenantId: string, from: string, name: string, subject: string, body: string, metaMessageId: string, options?: { inReplyTo?: string; references?: string; timestamp?: Date }) {
        const prisma = (await import('../config/database')).default;
        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        if (!tenant) return;

        const contact = await contactRepository.upsertByEmail(from, tenant.id, name);
        const conversation = await chatRepository.findOrCreateConversation(contact.id, tenant.id, 'EMAIL');

        const message = await chatRepository.createMessage({
            conversationId: conversation.id,
            tenantId: tenant.id,
            content: body,
            type: 'TEXT',
            direction: 'INBOUND',
            channel: 'EMAIL',
            metaMessageId,
        });

        // Store references for threading if available
        if (options?.references || options?.inReplyTo) {
            await (prisma.message as any).update({
                where: { id: message.id },
                data: {
                    content: body, // Ensure content is set
                    // We might need a separate column for references if we want proper threading
                    // For now, let's just make sure the event payload has them
                }
            });
        }

        eventBus.emitSystemEvent(SystemEvents.MESSAGE_RECEIVED, tenant.id, {
            ...this.transformMessage(message),
            contactId: contact.id,
            channel: 'EMAIL',
            subject,
            inReplyTo: options?.inReplyTo,
            references: options?.references,
            timestamp: options?.timestamp
        });

        return message;
    }

    async handleStatusUpdate(metaMessageId: string, status: string, errors?: any[]) {
        const statusMap: Record<string, string> = {
            sent: 'SENT', delivered: 'DELIVERED', read: 'READ', failed: 'FAILED',
        };
        const mappedStatus = (statusMap[status] || status).toUpperCase();

        try {
            await chatRepository.updateMessageStatus(metaMessageId, mappedStatus);
            if (mappedStatus === 'FAILED' && errors) {
                console.error(`[ChatService] ❌ Meta Message FAILED (wamid: ${metaMessageId}):`, JSON.stringify(errors, null, 2));
            }
            const { campaignService } = await import('./campaignService');
            await campaignService.handleStatusUpdate(metaMessageId, mappedStatus);
        } catch (err) { }
    }
}

export const chatService = new ChatService();
