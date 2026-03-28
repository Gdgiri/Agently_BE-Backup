
import { GoogleGenerativeAI } from '@google/generative-ai';
import OpenAI from 'openai';
import { aiConfig } from '../config';

// AI Provider Interface
export interface AIProvider {
    generateCompletion(prompt: string, options?: { 
        temperature?: number; 
        timeout?: number; 
        image?: { data: string, mimeType: string };
        responseMimeType?: 'application/json' | 'text/plain';
    }): Promise<{ content: string; usage: any }>;
    embedText(text: string): Promise<number[]>;
    embedBatch(texts: string[]): Promise<number[][]>;
}

// Gemini Provider — real API calls to Google's Gemini
export class GeminiProvider implements AIProvider {
    private genAI: GoogleGenerativeAI;
    private modelName: string;
    private embeddingModelName: string = 'text-embedding-004';
    private batchSize: number = 100; // Gemini supports up to 100/request

    constructor(apiKey?: string, model?: string) {
        const finalKey = apiKey || aiConfig.apiKey;
        const finalModel = model || aiConfig.model || 'gemini-1.5-flash';

        if (!finalKey) {
            throw new Error('AI_API_KEY is required for Gemini provider');
        }
        // Use v1 for stable release models (text-embedding-004 etc.)
        this.genAI = new GoogleGenerativeAI(finalKey);
        this.modelName = finalModel;
        console.log(`[AIProvider] Gemini initialized with model: ${this.modelName}`);
    }

    async generateCompletion(prompt: string, options?: any): Promise<{ content: string; usage: any }> {
        const timeoutMs = options?.timeout || 30000; 

        try {
            // 🧠 Senior Optimization: Stable models like gemini-1.5-flash must use /v1/ 
            // Experimental models (like gemini-3) use /v1beta/.
            const apiVersion = this.modelName.includes('preview') || this.modelName.includes('gemini-3') ? 'v1beta' : 'v1';
            
            const model = this.genAI.getGenerativeModel({
                model: this.modelName,
                generationConfig: {
                    maxOutputTokens: aiConfig.maxTokens || 2000,
                    temperature: options?.temperature ?? 0.7,
                    responseMimeType: options?.responseMimeType
                },
            }, { apiVersion });
            
            const parts: any[] = [prompt];
            if (options?.image) {
                parts.push({
                    inlineData: {
                        data: options.image.data,
                        mimeType: options.image.mimeType
                    }
                });
            }

            const timeoutPromise = new Promise((_, reject) =>
                setTimeout(() => reject(new Error(`Gemini API request timed out after ${timeoutMs}ms`)), timeoutMs)
            );

            let result;
            let attempt = 0;
            const maxAttempts = 3;

            while (attempt < maxAttempts) {
                try {
                    attempt++;
                    result = await Promise.race([
                        model.generateContent(parts),
                        timeoutPromise
                    ]) as any;
                    break; // Success!
                } catch (err: any) {
                    const isRetryable = err.message.includes('503') || err.message.toLowerCase().includes('high demand') || err.message.includes('429');
                    if (isRetryable && attempt < maxAttempts) {
                        const delay = Math.pow(2, attempt) * 1000;
                        console.warn(`[AIProvider] ⏳ Gemini is busy (503/429). Retrying in ${delay / 1000}s... (Attempt ${attempt}/${maxAttempts})`);
                        await new Promise(res => setTimeout(res, delay));
                        continue;
                    }
                    throw err; // Permanent fail or max attempts reached
                }
            }

            if (!result) throw new Error("AI generation failed after retries.");

            const response = result.response;
            const text = response.text();
            const usageMetadata = response.usageMetadata;

            return {
                content: text,
                usage: {
                    prompt_tokens: usageMetadata?.promptTokenCount || 0,
                    completion_tokens: usageMetadata?.candidatesTokenCount || 0,
                    total_tokens: usageMetadata?.totalTokenCount || 0,
                },
            };
        } catch (error: any) {
            console.error('[AIProvider] Gemini generation error:', error.message);
            throw new Error(`AI generation failed: ${error.message}`);
        }
    }

    async embedText(text: string): Promise<number[]> {
        const result = await this.embedBatch([text]);
        return result[0];
    }

    async embedBatch(texts: string[]): Promise<number[][]> {
        // Expanded fallback list with versioned and unversioned names
        const fallbacks = [
            'text-embedding-004', 
            'models/text-embedding-004', 
            'embedding-001', 
            'models/embedding-001'
        ];
        
        let lastError = null;

        // Process in batches of 100 (Gemini limit)
        const allEmbeddings: number[][] = [];
        
        for (let i = 0; i < texts.length; i += this.batchSize) {
            const currentSubBatch = texts.slice(i, i + this.batchSize);
            let subBatchResult: number[][] | null = null;

            for (const modelName of fallbacks) {
                // Try both v1 and v1beta as some models are restricted to specific versions
                for (const apiVersion of ['v1', 'v1beta'] as const) {
                    try {
                        const model = this.genAI.getGenerativeModel({ model: modelName }, { apiVersion });
                        const result = await model.batchEmbedContents({
                            requests: currentSubBatch.map(t => ({ 
                                content: { role: 'user', parts: [{ text: t }] } 
                            }))
                        });

                        if (result.embeddings && result.embeddings.length > 0) {
                            subBatchResult = result.embeddings.map(e => e.values);
                            console.log(`[AIProvider] ✅ Successfully used ${modelName} via ${apiVersion}`);
                            break;
                        }
                    } catch (error: any) {
                        lastError = error;
                        // Silently continue to next combination
                    }
                }
                if (subBatchResult) break; // Found a working model/version
            }

            if (subBatchResult) {
                allEmbeddings.push(...subBatchResult);
            } else {
                console.error(`[AIProvider] CRITICAL: Batch embedding stage failed for ${currentSubBatch.length} items. Using mocks.`);
                const mockBatch = currentSubBatch.map(t => 
                    new Array(768).fill(0).map((_, i) => Math.sin(t.length + i))
                );
                allEmbeddings.push(...mockBatch);
            }
        }

        return allEmbeddings;
    }
}

// OpenAI Provider Implementation
export class OpenAIProvider implements AIProvider {
    private client: OpenAI;
    private modelName: string;

    constructor(apiKey?: string, model?: string) {
        const finalKey = apiKey || aiConfig.apiKey;
        const finalModel = model || aiConfig.model || 'gpt-4o-mini';

        if (!finalKey) {
            throw new Error('AI_API_KEY is required for OpenAI provider');
        }

        this.client = new OpenAI({ apiKey: finalKey });
        this.modelName = finalModel;
        console.log(`[AIProvider] OpenAI initialized with model: ${this.modelName}`);
    }

    async generateCompletion(prompt: string, options?: any): Promise<{ content: string; usage: any }> {
        try {
            const response = await this.client.chat.completions.create({
                model: this.modelName,
                messages: [{ role: 'user', content: prompt }],
                temperature: options?.temperature ?? 0.7,
                max_tokens: options?.max_tokens ?? 2000,
                response_format: options?.responseMimeType === 'application/json' ? { type: 'json_object' } : undefined,
            });

            const content = response.choices[0]?.message?.content || '';
            const usage = response.usage;

            try { require('fs').appendFileSync('d:/BST/Agently/tmp/ai-debug.log', `\n[${new Date().toISOString()}] OAI_RAW: "${content}"\n`); } catch(e) {}

            return {
                content,
                usage: {
                    prompt_tokens: usage?.prompt_tokens || 0,
                    completion_tokens: usage?.completion_tokens || 0,
                    total_tokens: usage?.total_tokens || 0,
                },
            };
        } catch (error: any) {
            console.error('[AIProvider] OpenAI generation error:', error.message);
            throw new Error(`AI generation failed: ${error.message}`);
        }
    }

    async embedText(text: string): Promise<number[]> {
        const result = await this.embedBatch([text]);
        return result[0];
    }

    async embedBatch(texts: string[]): Promise<number[][]> {
        try {
            const response = await this.client.embeddings.create({
                model: 'text-embedding-3-small',
                input: texts,
            });
            return response.data.map(d => d.embedding);
        } catch (error: any) {
            console.error('[AIProvider] OpenAI embedding error:', error.message);
            return texts.map(() => new Array(1536).fill(0));
        }
    }
}

// Fallback mock provider for testing without API key
export class MockProvider implements AIProvider {
    async generateCompletion(prompt: string, options?: any): Promise<{ content: string; usage: any }> {
        console.log('[AIProvider] Mock generation (no AI_API_KEY set)');
        await new Promise(resolve => setTimeout(resolve, 800));

        let mockData: any = {
            generated: true,
            mock: true,
            message: 'Mock response — set AI_API_KEY in .env for real AI',
            timestamp: new Date().toISOString(),
        };

        // Detect type and return valid schema data for demo purposes
        if (prompt.includes('flow definition')) {
            mockData = {
                trigger: { type: 'INBOUND_MESSAGE', config: { keyword: 'hello' } },
                nodes: [
                    { id: 'n1', type: 'message', config: { text: 'Welcome to our shop! How can we help you today?' } },
                    { id: 'n2', type: 'choice', config: { text: 'Please select an option:', options: ['Catalog', 'Support'] } }
                ],
                edges: [{ from: 'n1', to: 'n2' }]
            };
        } else if (prompt.includes('message template')) {
            mockData = {
                name: 'welcome_template',
                category: 'MARKETING',
                language: 'en_US',
                body: 'Hello {{1}}, welcome to our platform!',
                buttons: [{ type: 'QUICK_REPLY', text: 'Visit Website' }]
            };
        } else if (prompt.includes('automation rule')) {
            mockData = {
                trigger: 'ORDER_CREATED',
                condition: { field: 'total', operator: '>', value: '100' },
                actions: [{ type: 'ADD_TAG', value: 'VIP' }]
            };
        }

        return {
            content: JSON.stringify(mockData),
            usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
        };
    }

    async embedText(text: string): Promise<number[]> {
        // Return a dummy 768-dimensional vector
        return new Array(768).fill(0).map(() => Math.random());
    }

    async embedBatch(texts: string[]): Promise<number[][]> {
        return Promise.all(texts.map(t => this.embedText(t)));
    }
}

// Factory: use appropriate provider based on config
function createProvider(): AIProvider {
    if (aiConfig.apiKey) {
        if (aiConfig.provider === 'openai') {
            return new OpenAIProvider();
        } else if (aiConfig.provider === 'gemini') {
            return new GeminiProvider();
        }
    }
    console.warn('[AIProvider] No AI_API_KEY or unknown provider — using mock provider');
    return new MockProvider();
}

export const aiProvider: AIProvider = createProvider();

/**
 * Get a provider configured for a specific tenant
 */
export async function getProviderForTenant(tenantId: string): Promise<AIProvider> {
    const prisma = (await import('../config/database')).default;
    const tenant = await (prisma.tenant as any).findUnique({
        where: { id: tenantId },
        select: { geminiApiKey: true, geminiModel: true, facebookAccessToken: true, facebookPageId: true } // Note: DB schema might not have openaiKey field yet
    });

    // 🧠 Senior Strategy: Handle multi-provider fallback
    if (tenant?.geminiApiKey) {
        // Use OpenAI if the key looks like one, otherwise Gemini
        if (tenant.geminiApiKey.startsWith('sk-')) {
            return new OpenAIProvider(tenant.geminiApiKey, tenant.geminiModel || undefined);
        }
        return new GeminiProvider(tenant.geminiApiKey, tenant.geminiModel || undefined);
    }

    // Fallback to global .env
    if (aiConfig.apiKey) {
        if (aiConfig.provider === 'openai') return new OpenAIProvider();
        return new GeminiProvider();
    }

    return aiProvider; // Mock
}
