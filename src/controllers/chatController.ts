
import { Response, NextFunction } from 'express';
import { TenantRequest } from '../middlewares/tenantResolver';
import { chatService } from '../services/chatService';

export class ChatController {
    async getConversations(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const conversations = await chatService.getConversations(req.tenant!.id);
            res.json({ success: true, data: conversations });
        } catch (error) { next(error); }
    }

    async getConversationById(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const conversation = await chatService.getConversationById(req.params.id, req.tenant!.id);
            if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
            res.json({ success: true, data: conversation });
        } catch (error) { next(error); }
    }

    async getMessages(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const messages = await chatService.getMessages(req.params.id, req.tenant!.id);
            res.json({ success: true, data: messages });
        } catch (error) { next(error); }
    }

    async sendMessage(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const { conversationId, content, type } = req.body;
            const message = await chatService.sendMessage(conversationId, content, type, req.tenant!.id, req.user?.userId);
            res.status(201).json({ success: true, data: message });
        } catch (error) { next(error); }
    }

    async markAsRead(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            await chatService.markAsRead(req.params.id, req.tenant!.id);
            res.json({ success: true });
        } catch (error) { next(error); }
    }
}

export const chatController = new ChatController();
