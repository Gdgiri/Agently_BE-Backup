import { Router } from 'express';
import { resolveTenant } from '../middlewares/tenantResolver';
import { getWebhookToken, regenerateWebhookTokenHandler } from '../controllers/webhookTokenController';

const router = Router();

// All routes require a valid tenant context (Bearer JWT or API Key)
router.use(resolveTenant);

// GET  /api/v1/settings/webhook-token            → get or create token
// POST /api/v1/settings/webhook-token/regenerate → replace token
router.get('/webhook-token', getWebhookToken as any);
router.post('/webhook-token/regenerate', regenerateWebhookTokenHandler as any);

export default router;
