import prisma from '../../../config/database';
import { getProviderForTenant } from '../../../ai/provider';

export class RagRetrievalService {
    /**
     * Retrieve relevant document chunks for a given query and tenant
     */
    async retrieveRelevantDocs(tenantId: string, query: string, limit: number = 3, flags?: { 
        useLeadRAG?: boolean, 
        useStudioKnowledge?: boolean,
        productIds?: string[] // 🚀 New: Filter knowledge by specific product IDs
    }) {
        try {
            const provider = await getProviderForTenant(tenantId);
            const queryEmbedding = await provider.embedText(query);

            const useLeadRAG = flags?.useLeadRAG ?? true;
            const useStudioKnowledge = flags?.useStudioKnowledge ?? true;

            // Define allowed types based on flags
            const allowedTypes = [];
            if (useLeadRAG) allowedTypes.push('URL');
            if (useStudioKnowledge) allowedTypes.push('FILE', 'MANUAL', 'BOT_DOC');

            if (allowedTypes.length === 0) return [];

            // Fetch chunks from all RAG sources for this tenant with type filtering
            const chunks = await (prisma as any).ragChunk.findMany({
                where: { 
                    source: { 
                        tenantId,
                        type: { in: allowedTypes },
                        productId: flags?.productIds && flags.productIds.length > 0 ? { in: flags.productIds } : undefined
                    } 
                },
                select: { 
                    id: true, 
                    content: true, 
                    embedding: true, 
                    source: { 
                        select: { url: true, title: true, type: true } 
                    } 
                }
            });

            if (chunks.length === 0) return [];

            const scoredChunks = chunks
                .map((chunk: any) => {
                    const vector = chunk.embedding as unknown as number[];
                    if (!vector) return { ...chunk, score: 0 };
                    
                    // Use cosine similarity
                    const score = this.cosineSimilarity(queryEmbedding, vector);
                    return {
                        id: chunk.id,
                        pageContent: chunk.content, // Changed from chunkText
                        metadata: {
                            source: chunk.source.url || chunk.source.title || 'Internal Knowledge',
                            type: chunk.source.type
                        },
                        score
                    };
                })
                .sort((a: any, b: any) => b.score - a.score)
                .slice(0, 10);

            // 🧠 Senior AI Tuning: 0.15 threshold for better knowledge 'recall' in noisy data
            return scoredChunks.filter((chunk: any) => chunk.score > 0.15);
        } catch (error) {
            console.error('[RagRetrievalService] Retrieval failed:', (error as Error).message);
            return [];
        }
    }

    private cosineSimilarity(vecA: number[], vecB: number[]): number {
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
}

export const ragRetrievalService = new RagRetrievalService();
