import puppeteer from 'puppeteer';
import * as cheerio from 'cheerio';
import prisma from '../../../config/database';
import { aiProvider } from '../../../ai/provider';

export class RagService {
    /**
     * Semantic Chunking: Splits text into chunks with overlap
     */
    chunkText(text: string, size: number = 1000, overlap: number = 200): string[] {
        if (!text || text.length < 50) return []; // Ignore empty or too-short pages
        const chunks: string[] = [];
        let start = 0;
        
        while (start < text.length) {
            const end = start + size;
            const chunk = text.substring(start, end);
            chunks.push(chunk);
            if (end >= text.length) break;
            start += (size - overlap);
        }
        return chunks;
    }

    /**
     * Cosine Similarity calculation for simple in-code vector search (MySQL fallback)
     */
    cosineSimilarity(vecA: number[], vecB: number[]): number {
        let dotProduct = 0;
        let normA = 0;
        let normB = 0;
        for (let i = 0; i < vecA.length; i++) {
            dotProduct += vecA[i] * vecB[i];
            normA += vecA[i] * vecA[i];
            normB += vecB[i] * vecB[i];
        }
        if (normA === 0 || normB === 0) return 0;
        return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
    }

    async ingestUrl(tenantId: string, url: string, sourceId: string) {
        let browser;
        try {
            await prisma.ragSource.update({ where: { id: sourceId }, data: { status: 'processing' } });

            // 1. Scrape Content via Puppeteer (Dynamic Rendering Support)
            browser = await puppeteer.launch({ 
                headless: true,
                args: ['--no-sandbox', '--disable-setuid-sandbox']
            });
            const page = await browser.newPage();
            await page.setViewport({ width: 1280, height: 800 });
            await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36');
            
            await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
            const html = await page.content();
            await browser.close();

            const $ = cheerio.load(html);
            
            // Focus on semantic content, strip noise
            $('script, style, noscript, iframe').remove();
            let semanticText = $('body').text().replace(/\s\s+/g, ' ').trim();

            console.log(`[RAG] Scraped ${url}. Cleaned Body Length: ${semanticText.length}`);

            // If aggressive cleaning took too much, revert slightly by taking a broader set of text
            if (semanticText.length < 100) {
               console.warn(`[RAG] Aggressive cleaning resulted in low content. Retrying with full text.`);
               semanticText = $.root().text().replace(/\s\s+/g, ' ').trim();
            }

            // 2. Chunk and Save
            const chunks = this.chunkText(semanticText);
            await this.saveChunks(sourceId, chunks, url);

            await prisma.ragSource.update({ 
                where: { id: sourceId }, 
                data: { status: 'completed', totalChunks: chunks.length } 
            });

            console.log(`[RAG] [SUCCESS] ${url} fully indexed with ${chunks.length} chunks.`);

        } catch (error) {
            console.error(`[RAG] Ingestion failed for ${url}:`, (error as Error).message);
            await prisma.ragSource.update({ where: { id: sourceId }, data: { status: 'failed' } });
            if (browser) await browser.close();
        }
    }

    /**
     * Ingest direct text content (e.g., from a PDF upload or manual entry in Bot Studio)
     */
    async ingestTextContent(tenantId: string, title: string, content: string, sourceId: string) {
        try {
            await prisma.ragSource.update({ where: { id: sourceId }, data: { status: 'processing', title } });

            const chunks = this.chunkText(content);
            await this.saveChunks(sourceId, chunks, title);

            await prisma.ragSource.update({ 
                where: { id: sourceId }, 
                data: { status: 'completed', totalChunks: chunks.length } 
            });

            console.log(`[RAG] [SUCCESS] Document "${title}" fully indexed with ${chunks.length} chunks.`);
        } catch (error) {
            console.error(`[RAG] Document ingestion failed for "${title}":`, (error as Error).message);
            await prisma.ragSource.update({ where: { id: sourceId }, data: { status: 'failed' } });
        }
    }

    private async saveChunks(sourceId: string, chunks: string[], label: string) {
        if (chunks.length === 0) return;
        console.log(`[RAG] Split into ${chunks.length} chunks for ${label}. Embedding in batches...`);
        
        try {
            // 1. Generate all embeddings in optimized batches
            const embeddings = await aiProvider.embedBatch(chunks);
            
            // 2. Prepare data for bulk insert
            const data = chunks.map((chunk, i) => ({
                sourceId,
                content: chunk.replace(/\0/g, '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ''),
                embedding: embeddings[i],
                index: i
            }));

            // 3. Perform bulk insert (MySQL supports createMany)
            await (prisma as any).ragChunk.createMany({
                data
            });

            console.log(`[RAG] Successfully saved ${chunks.length} chunks for ${label}`);
        } catch (error: any) {
            console.error(`[RAG] Failed to save chunks for ${label}:`, error.message);
            throw error;
        }
    }

    async queryKnowledge(tenantId: string, question: string, flags?: { useLeadRAG?: boolean, useStudioKnowledge?: boolean }) {
        // 1. Embed the question
        const queryVector = await aiProvider.embedText(question);

        const useLeadRAG = flags?.useLeadRAG ?? true;
        const useStudioKnowledge = flags?.useStudioKnowledge ?? true;

        // Define allowed types based on flags
        const allowedTypes = [];
        if (useLeadRAG) allowedTypes.push('URL');
        if (useStudioKnowledge) allowedTypes.push('FILE', 'MANUAL', 'BOT_DOC');

        if (allowedTypes.length === 0) return { answer: null, retrievedChunks: [] };

        // 2. Linear Scan for Similarity (Senior Note: Good for <10k chunks)
        const allChunks = await prisma.ragChunk.findMany({
            where: { 
                source: { 
                    tenantId,
                    type: { in: allowedTypes }
                } 
            },
            include: { source: true }
        });

        const ranked = allChunks.map(chunk => {
            const docVector = chunk.embedding as any as number[];
            const score = this.cosineSimilarity(queryVector, docVector);
            return {
                similarityScore: score,
                sourceTitle: chunk.source.title || chunk.source.url,
                chunkText: chunk.content
            };
        }).sort((a, b) => b.similarityScore - a.similarityScore)
          .filter(c => c.similarityScore > 0.45); // Senior Threshold: 0.45 for higher specificity

        const topK = ranked.slice(0, 3);
        
        // 3. Generate Answer using Top Context
        const context = topK.map(c => c.chunkText).join("\n---\n");
        const prompt = `You are an AI assistant for Agently. Using the provided context, answer the user's question accurately.
        
Context:
${context}

Question: ${question}`;

        const aiResponse = await aiProvider.generateCompletion(prompt, { temperature: 0.1 });

        return {
            answer: aiResponse.content,
            retrievedChunks: topK
        };
    }
}

export const ragService = new RagService();
