
import { Router } from 'express';
import { webhookController } from '../controllers/webhookController';
import { whatsAppWebhookHandler } from '../webhooks/whatsappWebhook';
import { instagramWebhookHandler } from '../webhooks/instagramWebhook';
import { facebookWebhookHandler } from '../webhooks/facebookWebhook';
import { telegramWebhookHandler } from '../webhooks/telegramWebhook';
import { whatsAppFlowWebhookHandler } from '../webhooks/whatsappFlowWebhook';
import { resolveTenant } from '../middlewares/tenantResolver';
import { validate } from '../middlewares/validate';
import { registerWebhookSchema } from '../validators';
import { receiveWebhookOrder } from '../controllers/webhookOrderController';
import { webhookTokenAuth } from '../middlewares/webhookTokenAuth';

const router = Router();

// Debug Logger: Log every single request that hits the /webhooks router
router.use((req, res, next) => {
    console.log(`[WebhookRouter] 📡 Request: ${req.method} ${req.originalUrl}`);
    next();
});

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

// ── Facebook Messenger Webhook ────────────────────────────────────────────────
router.get('/facebook', (req, res) => facebookWebhookHandler.verify(req, res));
router.get('/facebook/:tenantId', (req, res) => facebookWebhookHandler.verify(req, res));
router.post('/facebook', (req, res) => facebookWebhookHandler.receive(req, res));
router.post('/facebook/:tenantId', (req, res) => facebookWebhookHandler.receive(req, res));

// ── Telegram Webhook ──────────────────────────────────────────────────────────
router.get('/telegram/:tenantId', (req, res) => telegramWebhookHandler.verify(req, res));
router.post('/telegram/:tenantId', (req, res) => telegramWebhookHandler.receive(req, res));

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
