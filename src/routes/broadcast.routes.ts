import { Router } from 'express';
import { broadcastController } from '../controllers/broadcast.controller';
import { authenticate } from '../middlewares/auth';
import { resolveTenant } from '../middlewares/tenantResolver';

const router = Router();

router.use(authenticate);
router.use(resolveTenant);

router.post('/send', broadcastController.send);

export default router;
