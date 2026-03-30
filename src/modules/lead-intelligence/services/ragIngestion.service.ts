import prisma from '../../../config/database';
import { scraperService } from './scraper.service';
import { getProviderForTenant } from '../../../ai/provider';

export class RagIngestionService {
    async ingestWebsite(tenantId: string, url: string) {
        const provider = await getProviderForTenant(tenantId);
        const scraped = await scraperService.scrapeWebsite(tenantId, url);
        if (!scraped.textContent) return;

        // 1. Ensure a RagSource exists
        let source = await prisma.ragSource.findFirst({
            where: { tenantId, url }
        });

        if (!source) {
            source = await prisma.ragSource.create({
                data: {
                    tenantId,
                    url,
                    title: url,
                    status: 'processing',
                    type: 'URL'
                }
            });
        }

        const chunks = this.chunkText(scraped.textContent, 1000);
        
        const results = [];
        for (let i = 0; i < chunks.length; i++) {
            const chunk = chunks[i];
            const embedding = await provider.embedText(chunk);
            const doc = await (prisma as any).ragChunk.create({
                data: {
                    sourceId: source.id,
                    content: chunk,
                    embedding: embedding ? JSON.stringify(embedding) : undefined,
                    index: i
                }
            });
            results.push(doc);
        }

        // Update total chunks on source
        await prisma.ragSource.update({
            where: { id: source.id },
            data: { status: 'ready', totalChunks: chunks.length }
        });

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
