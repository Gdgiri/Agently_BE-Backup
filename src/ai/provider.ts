
import { GoogleGenerativeAI } from '@google/generative-ai';
import { aiConfig } from '../config';

// AI Provider Interface
export interface AIProvider {
    generateCompletion(prompt: string, options?: any): Promise<{ content: string; usage: any }>;
}

// Gemini Provider — real API calls to Google's Gemini
export class GeminiProvider implements AIProvider {
    private genAI: GoogleGenerativeAI;
    private modelName: string;

    constructor(apiKey?: string, model?: string) {
        const finalKey = apiKey || aiConfig.apiKey;
        const finalModel = model || aiConfig.model || 'gemini-1.5-flash';

        if (!finalKey) {
            throw new Error('AI_API_KEY is required for Gemini provider');
        }
        this.genAI = new GoogleGenerativeAI(finalKey);
        this.modelName = finalModel;
        console.log(`[AIProvider] Gemini initialized with model: ${this.modelName}`);
    }

    async generateCompletion(prompt: string, options?: any): Promise<{ content: string; usage: any }> {
        const timeoutMs = options?.timeout || 30000; // 30 second default timeout

        try {
            const model = this.genAI.getGenerativeModel({
                model: this.modelName,
                generationConfig: {
                    maxOutputTokens: aiConfig.maxTokens || 2000,
                    temperature: options?.temperature ?? 0.7,
                },
            });

            // Use Promise.race to implement timeout
            const timeoutPromise = new Promise((_, reject) =>
                setTimeout(() => reject(new Error(`Gemini API request timed out after ${timeoutMs}ms`)), timeoutMs)
            );

            const result = await Promise.race([
                model.generateContent(prompt),
                timeoutPromise
            ]) as any;

            const response = result.response;
            const text = response.text();

            // Extract usage metadata if available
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
}

// Factory: use Gemini if key is present, otherwise mock
function createProvider(): AIProvider {
    if (aiConfig.apiKey && aiConfig.provider === 'gemini') {
        return new GeminiProvider();
    }
    console.warn('[AIProvider] No AI_API_KEY or provider not "gemini" — using mock provider');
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
        select: { geminiApiKey: true, geminiModel: true }
    });

    if (tenant?.geminiApiKey) {
        return new GeminiProvider(tenant.geminiApiKey, tenant.geminiModel || undefined);
    }

    // Fallback to global .env if DB is empty
    if (aiConfig.apiKey && aiConfig.provider === 'gemini') {
        return new GeminiProvider();
    }

    return aiProvider; // MockProvider
}
