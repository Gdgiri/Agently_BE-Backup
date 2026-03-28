import { Router } from 'express';
import { authenticate } from '../../../middlewares/auth';
import { ragController } from '../controllers/rag.controller';

const router = Router();

// ALL RAG ROUTES REQUIRE AUTHENTICATION
router.use(authenticate);

// POST /api/v1/rag/ingest
router.post('/ingest', ragController.ingest);

// GET /api/v1/rag/sources
router.get('/sources', ragController.listSources);

// GET /api/v1/rag/stats
router.get('/stats', ragController.getStats);

// DELETE /api/v1/rag/sources/:id
router.delete('/sources/:id', ragController.deleteSource);

// PATCH /api/v1/rag/sources/:id
router.patch('/sources/:id', ragController.updateSource);

// POST /api/v1/rag/query
router.post('/query', ragController.query);

export default router;
