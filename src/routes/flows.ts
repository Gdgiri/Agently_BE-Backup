
import { Router } from 'express';
import { flowController } from '../controllers/flowController';
import { resolveTenant } from '../middlewares/tenantResolver';
import { validate } from '../middlewares/validate';
import { createFlowSchema } from '../validators';

const router = Router();
router.use(resolveTenant);

router.get('/', (req, res, next) => flowController.getAll(req as any, res, next));
router.get('/:id', (req, res, next) => flowController.getById(req as any, res, next));
router.post('/', validate(createFlowSchema), (req, res, next) => flowController.create(req as any, res, next));
router.put('/:id', (req, res, next) => flowController.update(req as any, res, next));
router.delete('/:id', (req, res, next) => flowController.delete(req as any, res, next));
router.patch('/:id/toggle', (req, res, next) => flowController.toggleEnabled(req as any, res, next));
router.post('/test-trigger', (req, res, next) => flowController.testTrigger(req as any, res, next));

export default router;
