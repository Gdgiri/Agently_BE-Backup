import { Router } from 'express';
import { categoryController } from '../controllers/categoryController';
import { resolveTenant } from '../middlewares/tenantResolver';

const router = Router();
router.use(resolveTenant);

router.get('/types', (req, res, next) => categoryController.getTypes(req as any, res));
router.get('/', (req, res, next) => categoryController.getAll(req as any, res));
router.post('/', (req, res, next) => categoryController.create(req as any, res));
router.put('/:id', (req, res, next) => categoryController.update(req as any, res));
router.delete('/:id', (req, res, next) => categoryController.delete(req as any, res));

export default router;
