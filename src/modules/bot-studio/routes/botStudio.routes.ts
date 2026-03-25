import { Router } from 'express';
import { botStudioController } from '../controllers/botStudio.controller';
import { authenticate } from '../../../middlewares/auth';
import multer from 'multer';

const router = Router();
const upload = multer({ storage: multer.memoryStorage() });

// Secure all Bot Studio endpoints
router.use(authenticate);

// Persona & Settings
router.get('/settings', (req, res) => botStudioController.getSettings(req, res));
router.patch('/settings', (req, res) => botStudioController.updateSettings(req, res));

// Knowledge Base
router.get('/knowledge/sources', (req, res) => botStudioController.getKnowledgeSources(req, res));
router.post('/knowledge/upload', upload.single('file'), (req, res) => botStudioController.uploadKnowledge(req, res));
router.delete('/knowledge/:id', (req, res) => botStudioController.deleteKnowledge(req, res));

export default router;
