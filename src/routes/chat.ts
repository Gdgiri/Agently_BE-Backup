
import { Router } from 'express';
import { chatController } from '../controllers/chatController';
import { resolveTenant } from '../middlewares/tenantResolver';
import { validate } from '../middlewares/validate';
import { sendMessageSchema } from '../validators';

const router = Router();
router.use(resolveTenant);

router.get('/conversations', (req, res, next) => chatController.getConversations(req as any, res, next));
router.get('/conversations/:id', (req, res, next) => chatController.getConversationById(req as any, res, next));
router.get('/conversations/:id/messages', (req, res, next) => chatController.getMessages(req as any, res, next));
router.post('/conversations/:id/read', (req, res, next) => chatController.markAsRead(req as any, res, next));
router.post('/messages', validate(sendMessageSchema), (req, res, next) => chatController.sendMessage(req as any, res, next));

export default router;
