
import { Router } from 'express';
import { contactController, tagController } from '../controllers/contactController';
import { resolveTenant } from '../middlewares/tenantResolver';
import { validate } from '../middlewares/validate';
import { createContactSchema, createTagSchema } from '../validators';

const router = Router();
router.use(resolveTenant);

import multer from 'multer';

const upload = multer({ storage: multer.memoryStorage() });

// Contacts (mounted at /contacts)
router.get('/', (req, res, next) => contactController.getAll(req as any, res, next));
router.get('/:id', (req, res, next) => contactController.getById(req as any, res, next));
router.post('/', validate(createContactSchema), (req, res, next) => contactController.create(req as any, res, next));
router.patch('/:id', (req, res, next) => contactController.update(req as any, res, next));
router.post('/import', upload.single('file'), (req, res, next) => contactController.importCsv(req as any, res, next));
router.post('/:id/tags', (req, res, next) => contactController.addTag(req as any, res, next));
router.delete('/:id/tags/:tagId', (req, res, next) => contactController.removeTag(req as any, res, next));

export default router;
