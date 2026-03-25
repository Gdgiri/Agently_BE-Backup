import { Request, Response } from 'express';
import { leadIntelligenceQueue } from '../jobs/leadIntelligence.worker';
import prisma from '../../../config/database';
import { ragRetrievalService } from '../services/ragRetrieval.service';

export class LeadIntelligenceController {
    async searchMap(req: Request, res: Response) {
        const { query, location, radius, autoEnrich } = req.body;
        const tenantId = (req as any).tenant?.id;

        if (!tenantId) return res.status(401).json({ error: 'Tenant context missing' });
        if (!query) return res.status(400).json({ error: 'Query is required' });

        const job = await leadIntelligenceQueue.add('mapFetchJob', {
            type: 'mapFetchJob',
            tenantId,
            data: { query, location, radius, autoEnrich }
        });

        res.json({ message: 'Map search started', jobId: job.id });
    }

    async enrichLeads(req: Request, res: Response) {
        const { mapLeadIds } = req.body;
        const tenantId = (req as any).tenant?.id;

        if (!tenantId) return res.status(401).json({ error: 'Tenant context missing' });
        if (!mapLeadIds || !Array.isArray(mapLeadIds)) {
            return res.status(400).json({ error: 'mapLeadIds array is required' });
        }

        const jobs = [];
        for (const id of mapLeadIds) {
            const job = await leadIntelligenceQueue.add('enrichmentJob', {
                type: 'enrichmentJob',
                tenantId,
                data: { mapLeadId: id }
            });
            jobs.push(job.id);
        }

        res.json({ message: 'Enrichment started', jobIds: jobs });
    }

    async scrapeUrl(req: Request, res: Response) {
        const { url } = req.body;
        const tenantId = (req as any).tenant?.id;

        if (!tenantId) return res.status(401).json({ error: 'Tenant context missing' });
        if (!url) return res.status(400).json({ error: 'URL is required' });

        const job = await leadIntelligenceQueue.add('scrapingJob', {
            type: 'scrapingJob',
            tenantId,
            data: { url }
        });

        res.json({ message: 'Scraping started', jobId: job.id });
    }

    async ingestRag(req: Request, res: Response) {
        const { url } = req.body;
        const tenantId = (req as any).tenant?.id;

        if (!tenantId) return res.status(401).json({ error: 'Tenant context missing' });
        if (!url) return res.status(400).json({ error: 'URL is required' });

        const job = await leadIntelligenceQueue.add('ragIngestionJob', {
            type: 'ragIngestionJob',
            tenantId,
            data: { url }
        });

        res.json({ message: 'RAG ingestion started', jobId: job.id });
    }

    async listLeads(req: Request, res: Response) {
        const tenantId = (req as any).tenant?.id;
        if (!tenantId) return res.status(401).json({ error: 'Tenant context missing' });
        const leads = await prisma.enrichedLead.findMany({
            where: { tenantId },
            include: { leadScores: true },
            orderBy: { createdAt: 'desc' }
        });

        res.json({ data: leads });
    }

    async getLead(req: Request, res: Response) {
        const { id } = req.params;
        const tenantId = (req as any).tenant?.id;
        if (!tenantId) return res.status(401).json({ error: 'Tenant context missing' });

        const lead = await prisma.enrichedLead.findFirst({
            where: { id, tenantId },
            include: { 
                leadScores: true,
                mapLead: true 
            }
        });

        if (!lead) return res.status(404).json({ error: 'Lead not found' });

        res.json(lead);
    }

    async queryRag(req: Request, res: Response) {
        const { query } = req.body;
        const tenantId = (req as any).tenant?.id;

        if (!tenantId) return res.status(401).json({ error: 'Tenant context missing' });
        if (!query) return res.status(400).json({ error: 'Query is required' });

        const results = await ragRetrievalService.retrieveRelevantDocs(tenantId, query);
        res.json(results);
    }

    async listMapLeads(req: Request, res: Response) {
        const tenantId = (req as any).tenant?.id;
        const { jobId } = req.query;
        if (!tenantId) return res.status(401).json({ error: 'Tenant context missing' });

        const where: any = { tenantId };
        if (jobId) where.jobId = jobId as string;

        const leads = await prisma.mapLead.findMany({
            where,
            orderBy: { createdAt: 'desc' }
        });

        res.json({ data: leads });
    }

    async getJobResult(req: Request, res: Response) {
        const { jobId } = req.params;
        const job = await leadIntelligenceQueue.getJob(jobId);

        if (!job) return res.status(404).json({ error: 'Job not found' });
        
        const state = await job.getState();
        res.json({
            id: job.id,
            state,
            progress: job.progress,
            result: job.returnvalue,
            failedReason: job.failedReason
        });
    }

    async saveSelectedLeads(req: Request, res: Response) {
        const { leads } = req.body;
        const tenantId = (req as any).tenant?.id;

        if (!tenantId) return res.status(401).json({ error: 'Tenant context missing' });
        if (!leads || !Array.isArray(leads)) return res.status(400).json({ error: 'Leads array required' });

        const saved = [];
        for (const place of leads) {
            const externalId = place.place_id || place.id;
            if (!externalId) {
                console.warn('[LeadIntelligence] Skipping lead without valid ID:', place.name);
                continue;
            }

            const lead = await prisma.mapLead.upsert({
                where: { id: externalId },
                update: {},
                create: {
                    id: externalId,
                    tenantId,
                    name: place.name || 'Unknown',
                    phone: place.formatted_phone_number || place.phone || null,
                    address: place.formatted_address || place.address || null,
                    rating: place.rating || null,
                    userRatingsTotal: place.user_ratings_total || null,
                    website: place.website || null,
                    lat: place.geometry?.location?.lat || place.lat || null,
                    lng: place.geometry?.location?.lng || place.lng || null,
                    source: 'google_maps',
                    rawJson: place
                }
            });
            saved.push(lead);
        }

        res.json({ message: 'Leads saved successfully', count: saved.length });
    }
}

export const leadIntelligenceController = new LeadIntelligenceController();
