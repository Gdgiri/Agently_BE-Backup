import prisma from '../../../config/database';
import { scraperService } from './scraper.service';
import { getProviderForTenant } from '../../../ai/provider';

export class RagIngestionService {
    async ingestWebsite(tenantId: string, url: string) {
        const provider = await getProviderForTenant(tenantId);
        const scraped = await scraperService.scrapeWebsite(tenantId, url);
        if (!scraped.textContent) return;

        const chunks = this.chunkText(scraped.textContent, 1000);
        
        const results = [];
        for (const chunk of chunks) {
            const embedding = await provider.embedText(chunk);
            const doc = await prisma.ragDocument.create({
                data: {
                    tenantId,
                    sourceUrl: url,
                    chunkText: chunk,
                    embeddingVector: embedding || undefined,
                    metadata: { scrapedAt: new Date(), dataId: scraped.id }
                }
            });
            results.push(doc);
        }
        return results;
    }

    private chunkText(text: string, size: number): string[] {
        const chunks = [];
        for (let i = 0; i < text.length; i += size) {
            chunks.push(text.slice(i, Math.min(i + size, text.length)));
        }
        return chunks;
    }
}

export const ragIngestionService = new RagIngestionService();
