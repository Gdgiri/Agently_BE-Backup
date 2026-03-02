
import { Router } from 'express';
import { webhookController } from '../controllers/webhookController';
import { whatsAppWebhookHandler } from '../webhooks/whatsappWebhook';
import { instagramWebhookHandler } from '../webhooks/instagramWebhook';
import { whatsAppFlowWebhookHandler } from '../webhooks/whatsappFlowWebhook';
import { resolveTenant } from '../middlewares/tenantResolver';
import { validate } from '../middlewares/validate';
import { registerWebhookSchema } from '../validators';
import { receiveWebhookOrder } from '../controllers/webhookOrderController';
import { webhookTokenAuth } from '../middlewares/webhookTokenAuth';

const router = Router();

// ── WhatsApp Webhook (no tenant middleware — Meta verification) ───────────────
router.get('/whatsapp', (req, res) => whatsAppWebhookHandler.verify(req, res));
router.get('/whatsapp/:tenantId', (req, res) => whatsAppWebhookHandler.verify(req, res));
router.post('/whatsapp', (req, res) => whatsAppWebhookHandler.receive(req, res));
router.post('/whatsapp/:tenantId', (req, res) => whatsAppWebhookHandler.receive(req, res));

// ── Instagram Webhook ─────────────────────────────────────────────────────────
router.get('/instagram', (req, res) => instagramWebhookHandler.verify(req, res));
router.get('/instagram/:tenantId', (req, res) => instagramWebhookHandler.verify(req, res));
router.post('/instagram', (req, res) => instagramWebhookHandler.receive(req, res));
router.post('/instagram/:tenantId', (req, res) => instagramWebhookHandler.receive(req, res));

// ── WhatsApp Flows ────────────────────────────────────────────────────────────
router.post('/flows/:tenantId', (req, res) => whatsAppFlowWebhookHandler.handle(req, res));

// ── Universal Order Webhook (external client websites → CRM) ─────────────────
// NEW: Token is embedded in the URL — no secret header required
// POST /api/v1/webhooks/orders/:token
// Auth : webhookTokenAuth validates :token and attaches req.resolvedTenantId
router.post('/orders/:token', webhookTokenAuth, receiveWebhookOrder as any);

// ── Tenant webhook subscriptions ──────────────────────────────────────────────
router.post('/', resolveTenant, validate(registerWebhookSchema), (req, res, next) => webhookController.register(req as any, res, next));
router.get('/', resolveTenant, (req, res, next) => webhookController.getAll(req as any, res, next));
router.delete('/:id', resolveTenant, (req, res, next) => webhookController.delete(req as any, res, next));

export default router;
