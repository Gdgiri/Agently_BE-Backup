
import { Router } from 'express';
import { tenantController } from '../controllers/tenantController';
import { resolveTenant } from '../middlewares/tenantResolver';

const router = Router();
router.use(resolveTenant);

router.get('/settings', (req, res, next) => tenantController.getSettings(req as any, res, next));
router.put('/settings', (req, res, next) => tenantController.updateSettings(req as any, res, next));
router.patch('/settings', (req, res, next) => tenantController.updateSettings(req as any, res, next));

router.get('/api-keys', (req, res, next) => tenantController.getApiKeys(req as any, res, next));
router.post('/api-keys', (req, res, next) => tenantController.generateApiKey(req as any, res, next));
router.delete('/api-keys/:id', (req, res, next) => tenantController.revokeApiKey(req as any, res, next));
router.post('/connection-test', (req, res, next) => tenantController.testWhatsAppConnection(req as any, res, next));

export default router;
