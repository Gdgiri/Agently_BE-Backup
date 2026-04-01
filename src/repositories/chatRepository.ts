
import prisma from '../config/database';

export class ChatRepository {
    async findConversations(tenantId: string) {
        return prisma.conversation.findMany({
            where: { tenantId },
            take: 50, // 🏎️ SPEED FIX: Stop fetching thousands of chats at once to prevent timeouts
            include: {
                contact: { include: { tags: { include: { tag: true } } } },
                messages: { take: 1, orderBy: { createdAt: 'desc' } },
            },
            orderBy: { lastMessageAt: 'desc' },
        });
    }

    async findConversationById(id: string, tenantId: string) {
        return prisma.conversation.findFirst({
            where: { id, tenantId },
            include: {
                contact: { include: { tags: { include: { tag: true } } } },
                messages: { orderBy: { createdAt: 'asc' } },
            },
        });
    }

    async findOrCreateConversation(contactId: string, tenantId: string, channel: string = 'WHATSAPP') {
        let conversation = await prisma.conversation.findFirst({
            where: { contactId, tenantId, channel, status: 'OPEN' },
        });

        if (!conversation) {
            conversation = await prisma.conversation.create({
                data: { contactId, tenantId, channel },
            });
        }

        return conversation;
    }

    async createMessage(data: {
        conversationId: string;
        tenantId: string;
        senderId?: string;
        content: string;
        type: string;
        direction: string;
        channel?: string;
        metaMessageId?: string;
        buttonId?: string;
        mediaUrl?: string;
    }) {
        // 💡 PROTECTION: If metaMessageId is provided, check if it already exists to avoid crashes
        if (data.metaMessageId) {
            const existing = await prisma.message.findUnique({
                where: { metaMessageId: data.metaMessageId }
            });
            if (existing) {
                console.log(`[ChatRepository] 🛡️ Duplicate message detected (metaId: ${data.metaMessageId}), skipping creation.`);
                return existing;
            }
        }

        try {
            const message = await prisma.message.create({
                data: {
                    ...data,
                    channel: data.channel || 'WHATSAPP'
                }
            });

            // Update conversation lastMessageAt
            await prisma.conversation.update({
                where: { id: data.conversationId },
                data: { lastMessageAt: new Date() },
            });

            return message;
        } catch (error: any) {
            // 🛡️ RACE CONDITION HANDLER: If creation fails due to unique constraint, return the existing message
            if (error.code === 'P2002' && data.metaMessageId) {
                console.log(`[ChatRepository] 🛡️ Race condition handled (metaId: ${data.metaMessageId}), returning existing message.`);
                const existing = await prisma.message.findUnique({
                    where: { metaMessageId: data.metaMessageId }
                });
                return existing || Promise.reject(error);
            }
            throw error;
        }
    }

    async updateMessageMetaId(id: string, metaMessageId: string) {
        return prisma.message.update({
            where: { id },
            data: { metaMessageId },
        });
    }

    async updateMessageStatus(idOrMetaId: string, status: string, isLocalId: boolean = false) {
        if (isLocalId) {
            return prisma.message.update({
                where: { id: idOrMetaId },
                data: { status },
            });
        }
        return prisma.message.updateMany({
            where: { metaMessageId: idOrMetaId },
            data: { status },
        });
    }

    async findMessages(conversationId: string, tenantId: string, take?: number, orderByDirection: 'asc' | 'desc' = 'asc') {
        return prisma.message.findMany({
            where: { conversationId, tenantId },
            orderBy: { createdAt: orderByDirection },
            take
        });
    }

    async countUnread(conversationId: string, tenantId: string) {
        return prisma.message.count({
            where: {
                conversationId,
                tenantId,
                direction: 'INBOUND',
                status: { notIn: ['READ', 'read'] }
            }
        });
    }

    async markMessagesAsRead(conversationId: string, tenantId: string) {
        return prisma.message.updateMany({
            where: {
                conversationId,
                tenantId,
                direction: 'INBOUND',
                status: { notIn: ['READ', 'read'] }
            },
            data: { status: 'READ' }
        });
    }

    async getLastInboundMessage(conversationId: string, tenantId: string) {
        return prisma.message.findFirst({
            where: { conversationId, tenantId, direction: 'INBOUND' },
            orderBy: { createdAt: 'desc' }
        });
    }
}

export const chatRepository = new ChatRepository();
