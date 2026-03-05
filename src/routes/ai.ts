
import { Router } from 'express';
import { aiController } from '../controllers/aiController';
import { resolveTenant } from '../middlewares/tenantResolver';
import { validate } from '../middlewares/validate';
import { aiGenerateSchema } from '../validators';

const router = Router();
router.use(resolveTenant);

router.post('/generate-flow', validate(aiGenerateSchema), (req, res, next) => aiController.generateFlow(req as any, res, next));
router.post('/generate-template', validate(aiGenerateSchema), (req, res, next) => aiController.generateTemplate(req as any, res, next));
router.post('/generate-rule', validate(aiGenerateSchema), (req, res, next) => aiController.generateRule(req as any, res, next));
router.post('/chat-assist', validate(aiGenerateSchema), (req, res, next) => aiController.chatAssist(req as any, res, next));

// Bot Studio endpoints
router.post('/test-persona', (req, res, next) => aiController.testPersona(req as any, res, next));
router.post('/analyze-intent', (req, res, next) => aiController.analyzeIntent(req as any, res, next));

// Settings persistence
router.get('/settings', (req, res, next) => aiController.getSettings(req as any, res, next));
router.post('/settings', (req, res, next) => aiController.updateSettings(req as any, res, next));

export default router;
