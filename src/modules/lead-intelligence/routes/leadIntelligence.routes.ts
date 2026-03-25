import { Router } from 'express';
import { leadIntelligenceController } from '../controllers/leadIntelligence.controller';
import { ragController } from '../../rag/controllers/rag.controller';

const router = Router();

router.post('/map/search', leadIntelligenceController.searchMap);
router.post('/map/save', leadIntelligenceController.saveSelectedLeads);
router.post('/enrich', leadIntelligenceController.enrichLeads);
router.post('/scrape', leadIntelligenceController.scrapeUrl);
// RAG Endpoints (Frontend Team Prefers /leads/rag-*)
router.post('/rag-ingest', ragController.ingest);
router.post('/rag-query', ragController.query);
router.get('/rag-sources', ragController.listSources);
router.get('/rag-stats', ragController.getStats);
router.delete('/rag-sources/:id', ragController.deleteSource);

router.get('/', leadIntelligenceController.listLeads);
router.get('/map/discovered', leadIntelligenceController.listMapLeads);
router.get('/jobs/:jobId', leadIntelligenceController.getJobResult);
router.get('/:id', leadIntelligenceController.getLead);

export default router;
