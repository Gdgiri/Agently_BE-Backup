
import { Router } from 'express';
import { staffController } from '../controllers/staffController';
import { resolveTenant } from '../middlewares/tenantResolver';

const router = Router();
router.use(resolveTenant);

router.get('/', (req, res, next) => staffController.getAll(req as any, res, next));
router.post('/', (req, res, next) => staffController.create(req as any, res, next));
router.patch('/:id', (req, res, next) => staffController.update(req as any, res, next));

export default router;
