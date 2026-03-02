import { Router } from 'express';
import { campaignController } from '../controllers/campaignController';
import { authenticate } from '../middlewares/auth';
import { tenantResolver } from '../middlewares/tenantResolver';

const router = Router();

router.use(authenticate);
router.use(tenantResolver);

router.get('/', campaignController.getAll);
router.post('/', campaignController.create);
router.get('/:id', campaignController.getById);
router.put('/:id', campaignController.update);
router.delete('/:id', campaignController.delete);

// Trigger broadcast manually
router.post('/:id/broadcast', campaignController.execute);

export default router;
