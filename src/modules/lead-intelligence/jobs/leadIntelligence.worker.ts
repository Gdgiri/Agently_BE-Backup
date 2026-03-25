import { Queue, Worker, Job } from 'bullmq';
import { redisConnection } from './redis-config';
import { googleMapsService } from '../services/googleMaps.service';
import { scraperService } from '../services/scraper.service';
import { leadEnrichmentService } from '../services/leadEnrichment.service';
import { ragService } from '../../rag/services/rag.service';
import { leadScoringService } from '../services/leadScoring.service';

// Queue Definition
export const leadIntelligenceQueue = new Queue('lead-intelligence', {
    connection: redisConnection,
    defaultJobOptions: {
        attempts: 3,
        backoff: {
            type: 'exponential',
            delay: 1000,
        },
    },
});

leadIntelligenceQueue.on('error', (error) => {
    console.warn('[LeadIntelligenceQueue] Redis connection error:', error.message);
});

// Worker Definition
export const leadIntelligenceWorker = new Worker(
    'lead-intelligence',
    async (job: Job) => {
        const { type, tenantId, data } = job.data;
        console.log(`Processing job ${job.id} of type ${type} for tenant ${tenantId}`);

        try {
            switch (type) {
                case 'mapFetchJob':
                    const options = {
                        previewOnly: !data.autoEnrich, // If not auto-enrich, we only preview
                        filters: {
                            hasPhone: data.hasPhone,
                            hasWebsite: data.hasWebsite,
                            hasEmail: data.hasEmail
                        }
                    };
                    const leads = await googleMapsService.searchPlaces(tenantId, data.query, data.location, data.radius, job.id, options);
                    
                    if (data.autoEnrich && leads.length > 0) {
                        for (const lead of leads) {
                            await leadIntelligenceQueue.add('enrichmentJob', {
                                type: 'enrichmentJob',
                                tenantId,
                                data: { mapLeadId: lead.id }
                            });
                        }
                    }
                    return leads;
                
                case 'scrapingJob':
                    return await scraperService.scrapeWebsite(tenantId, data.url);
                
                case 'enrichmentJob':
                    const lead = await leadEnrichmentService.enrichLead(tenantId, data.mapLeadId);
                    if (lead) {
                        await leadScoringService.scoreLead(tenantId, lead.id);
                        // Bonus: Trigger webhooks here or in controller
                    }
                    return lead;
                
                case 'ragIngestionJob':
                    return await ragService.ingestUrl(tenantId, data.url, data.sourceId);
                
                default:
                    throw new Error(`Unknown job type: ${type}`);
            }
        } catch (error) {
            console.error(`Error in job ${job.id}:`, (error as Error).message);
            throw error;
        }
    },
    { connection: redisConnection }
);

leadIntelligenceWorker.on('completed', (job) => {
    console.log(`Job ${job.id} completed successfully`);
});

leadIntelligenceWorker.on('failed', (job, err) => {
    console.error(`Job ${job?.id} failed:`, err.message);
});

leadIntelligenceWorker.on('error', (error) => {
    console.warn('[LeadIntelligenceWorker] Redis connection error:', error.message);
});
