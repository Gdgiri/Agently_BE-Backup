
import { Router } from 'express';
import { appointmentController } from '../controllers/appointmentController';
import { resolveTenant } from '../middlewares/tenantResolver';
import { validate } from '../middlewares/validate';
import { createAppointmentSchema, updateAppointmentSchema } from '../validators';

const router = Router();
router.use(resolveTenant);

router.get('/', (req, res, next) => appointmentController.getAll(req as any, res, next));
router.get('/:id', (req, res, next) => appointmentController.getById(req as any, res, next));
router.post('/', validate(createAppointmentSchema), (req, res, next) => appointmentController.create(req as any, res, next));
router.patch('/:id', validate(updateAppointmentSchema), (req, res, next) => appointmentController.update(req as any, res, next));

export default router;
