
import { Router } from 'express';
import { templateController } from '../controllers/templateController';
import { resolveTenant } from '../middlewares/tenantResolver';
import { validate } from '../middlewares/validate';
import { createTemplateSchema } from '../validators';

const router = Router();
router.use(resolveTenant);

router.get('/', (req, res, next) => templateController.getAll(req as any, res, next));
router.post('/', validate(createTemplateSchema), (req, res, next) => templateController.create(req as any, res, next));
router.post('/:id/submit-to-meta', (req, res, next) => templateController.submitToMeta(req as any, res, next));
router.delete('/:id', (req, res, next) => templateController.delete(req as any, res, next));

router.post('/sync-meta', (req, res, next) => templateController.syncFromMeta(req as any, res, next));
router.post('/:id/sync-meta', (req, res, next) => templateController.syncOneFromMeta(req as any, res, next));

export default router;
