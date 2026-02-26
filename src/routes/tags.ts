
import { Router } from 'express';
import { tagController } from '../controllers/contactController';
import { resolveTenant } from '../middlewares/tenantResolver';
import { validate } from '../middlewares/validate';
import { createTagSchema } from '../validators';

const router = Router();
router.use(resolveTenant);

router.get('/', (req, res, next) => tagController.getAll(req as any, res, next));
router.post('/', validate(createTagSchema), (req, res, next) => tagController.create(req as any, res, next));
router.delete('/:id', (req, res, next) => tagController.delete(req as any, res, next));

export default router;
