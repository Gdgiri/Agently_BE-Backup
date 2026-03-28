
import { Router } from 'express';
import { orderController } from '../controllers/orderController';
import { resolveTenant } from '../middlewares/tenantResolver';
import { validate } from '../middlewares/validate';
import { createOrderSchema } from '../validators';

const router = Router();
router.use(resolveTenant);

router.get('/', (req, res, next) => orderController.getAll(req as any, res, next));
router.get('/:id', (req, res, next) => orderController.getById(req as any, res, next));
router.post('/', validate(createOrderSchema), (req, res, next) => orderController.create(req as any, res, next));
router.patch('/:id/status', (req, res, next) => orderController.updateStatus(req as any, res, next));

export default router;
