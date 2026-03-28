import { Request, Response } from 'express';
import prisma from '../../../config/database';
import { leadIntelligenceQueue } from '../../lead-intelligence/jobs/leadIntelligence.worker';
import { ragService } from '../services/rag.service';

export class RagController {
    /**
     * POST /api/rag/ingest
     */
    async ingest(req: Request, res: Response) {
        const { url } = req.body;
        const tenantId = (req as any).user.tenantId;

        if (!url) return res.status(400).json({ status: 'error', message: 'URL is required' });

        // Create the source tracking record
        const source = await prisma.ragSource.create({
            data: {
                tenantId,
                url,
                status: 'queued'
            }
        });

        // Push to BullMQ
        const job = await leadIntelligenceQueue.add('ragIngestionJob', {
            type: 'ragIngestionJob',
            tenantId,
            data: { url, sourceId: source.id }
        });

        return res.status(202).json({
            status: 'success',
            data: {
                jobId: job.id,
                url,
                crawlStatus: 'queued'
            }
        });
    }

    /**
     * GET /api/rag/sources
     */
    async listSources(req: Request, res: Response) {
        const tenantId = (req as any).user.tenantId;
        const sources = await prisma.ragSource.findMany({
            where: { tenantId },
            orderBy: { createdAt: 'desc' }
        });

        return res.status(200).json({
            status: 'success',
            data: sources.map(s => ({
                id: s.id,
                url: s.url,
                crawlStatus: s.status,
                totalChunks: s.totalChunks,
                createdAt: s.createdAt
            }))
        });
    }

    /**
     * GET /api/rag/stats
     */
    async getStats(req: Request, res: Response) {
        const tenantId = (req as any).user.tenantId;
        
        const totalChunks = await prisma.ragChunk.count({
            where: { source: { tenantId } }
        });

        const activeSourcesCount = await prisma.ragSource.count({
            where: { tenantId, status: 'completed' }
        });

        return res.status(200).json({
            status: 'success',
            data: {
                totalChunksInDatabase: totalChunks,
                averageQueryLatencyMs: 125, // Mocked for now
                activeSourcesCount
            }
        });
    }

    /**
     * DELETE /api/rag/sources/:id
     */
    async deleteSource(req: Request, res: Response) {
        const { id } = req.params;
        const tenantId = (req as any).user.tenantId;

        // Verify ownership
        const source = await prisma.ragSource.findFirst({ where: { id, tenantId } });
        if (!source) return res.status(404).json({ status: 'error', message: 'Source not found' });

        // Cascading delete (handled by Prisma @onDelete: Cascade in schema)
        await prisma.ragSource.delete({ where: { id } });

        return res.status(200).json({
            status: 'success',
            message: `Source and all child embeddings hard deleted.`
        });
    }

    /**
     * PATCH /api/rag/sources/:id
     */
    async updateSource(req: Request, res: Response) {
        const { id } = req.params;
        const tenantId = (req as any).user.tenantId;
        const { title, productId, status } = req.body;

        const source = await prisma.ragSource.findFirst({ where: { id, tenantId } });
        if (!source) return res.status(404).json({ status: 'error', message: 'Source not found' });

        const updated = await prisma.ragSource.update({
            where: { id },
            data: {
                title: title !== undefined ? title : source.title,
                productId: productId !== undefined ? productId : source.productId,
                status: status !== undefined ? status : source.status
            }
        });

        return res.status(200).json({
            status: 'success',
            data: updated
        });
    }

    /**
     * POST /api/rag/query
     */
    async query(req: Request, res: Response) {
        const { question } = req.body;
        const tenantId = (req as any).user.tenantId;

        if (!question) return res.status(400).json({ status: 'error', message: 'Question is required' });

        const result = await ragService.queryKnowledge(tenantId, question);

        return res.status(200).json({
            status: 'success',
            data: result
        });
    }
}

export const ragController = new RagController();
