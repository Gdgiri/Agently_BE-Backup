
import { Router } from 'express';
import { campaignController } from '../controllers/campaignController';
import { resolveTenant } from '../middlewares/tenantResolver';
import { validate } from '../middlewares/validate';
import { createCampaignSchema } from '../validators';

const router = Router();
router.use(resolveTenant);

router.get('/', (req, res, next) => campaignController.getAll(req as any, res, next));
router.get('/verify-keyword', (req, res, next) => campaignController.verifyKeyword(req as any, res, next));
router.get('/:id', (req, res, next) => campaignController.getById(req as any, res, next));
router.post('/', validate(createCampaignSchema), (req, res, next) => campaignController.create(req as any, res, next));
router.put('/:id', (req, res, next) => campaignController.update(req as any, res, next));
router.delete('/:id', (req, res, next) => campaignController.delete(req as any, res, next));
router.post('/:id/execute', (req, res, next) => campaignController.execute(req as any, res, next));

export default router;
