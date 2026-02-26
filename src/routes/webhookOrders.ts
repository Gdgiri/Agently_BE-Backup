import { Router } from 'express';
import {
    getWebhookOrders,
    getWebhookOrderById,
} from '../controllers/webhookOrderController';

const router = Router();

// GET /api/v1/webhook-orders         — list all, newest first
router.get('/', getWebhookOrders);

// GET /api/v1/webhook-orders/:id     — single order with rawPayload
router.get('/:id', getWebhookOrderById);

export default router;
