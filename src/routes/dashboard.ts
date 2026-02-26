
import { Router } from 'express';
import { dashboardController } from '../controllers/dashboardController';
import { resolveTenant } from '../middlewares/tenantResolver';

const router = Router();

router.use(resolveTenant);

router.get('/stats', dashboardController.getStats);

export default router;
