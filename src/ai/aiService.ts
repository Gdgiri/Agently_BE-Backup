
import { getProviderForTenant, aiProvider } from './provider';
import prisma from '../config/database';
import { aiConfig } from '../config';

export class AIService {
  private rateLimitMap = new Map<string, number[]>(); // tenantId → timestamps

  private checkRateLimit(tenantId: string) {
    const now = Date.now();
    const windowMs = 60 * 1000; // 1 minute
    const existing = this.rateLimitMap.get(tenantId) || [];
    const recent = existing.filter(ts => now - ts < windowMs);

    if (recent.length >= aiConfig.rateLimitPerMinute) {
      throw new Error(`Rate limit exceeded: ${aiConfig.rateLimitPerMinute} requests/minute`);
    }

    recent.push(now);
    this.rateLimitMap.set(tenantId, recent);
  }

  private async logUsage(tenantId: string, prompt: string, response: any, type: string) {
    try {
      await prisma.aIGenerationLog.create({
        data: { tenantId, prompt, response, type },
      });
    } catch (err) {
      console.error('[AIService] Failed to log usage:', err);
    }
  }

  /**
   * Extract JSON from AI response text that may contain markdown code fences
   */
  private extractJSON(text: string): string {
    // Try to extract JSON from markdown code blocks
    const jsonBlockMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
    if (jsonBlockMatch) {
      return jsonBlockMatch[1].trim();
    }
    // If text already looks like JSON, return as-is
    const trimmed = text.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      return trimmed;
    }
    return text;
  }

  /**
   * Fetch context for the AI (e.g. Products/Inventory)
   */
  private async getContext(tenantId: string) {
    try {
      const products = await prisma.product.findMany({
        where: { tenantId, status: 'ACTIVE' },
        take: 10,
        select: { title: true, price: true, currency: true, description: true }
      });

      if (products.length === 0) return '';

      const contextString = products.map(p =>
        `- ${p.title}: ${p.currency} ${p.price}${p.description ? ` (${p.description})` : ''}`
      ).join('\n');

      return `\n\nCUSTOMER INVENTORY / PRODUCTS:\n${contextString}\n`;
    } catch (err) {
      console.error('[AIService] Failed to fetch context:', err);
      return '';
    }
  }

  async generateFlow(tenantId: string, prompt: string) {
    this.checkRateLimit(tenantId);

    const systemPrompt = `You are a WhatsApp automation flow builder AI. Based on the user's request, generate a flow definition as a valid JSON object.

The JSON must follow this exact structure:
{
  "trigger": {
    "type": "INBOUND_MESSAGE" | "ORDER_CREATED" | "APPOINTMENT_CREATED" | "TAG_ADDED" | "SCHEDULE",
    "config": { "keyword": "..." }
  },
  "nodes": [
    { "id": "n1", "type": "message" | "condition" | "delay" | "action" | "choice", "config": { "text": "..." } }
  ],
  "edges": [
    { "from": "n1", "to": "n2", "condition": "optional condition label" }
  ]
}

IMPORTANT: Return ONLY the JSON object, no additional text or explanation.

User Request: ${prompt}`;

    const result = await (await getProviderForTenant(tenantId)).generateCompletion(systemPrompt);
    const jsonContent = this.extractJSON(result.content);

    let parsed;
    try {
      parsed = JSON.parse(jsonContent);
    } catch (e) {
      console.error('[AIService] Failed to parse Flow JSON:', jsonContent);
      throw new Error("AI returned invalid JSON format. Please try again.");
    }

    await this.logUsage(tenantId, prompt, parsed, 'FLOW');
    return { flow: parsed, usage: result.usage };
  }

  async generateTemplate(tenantId: string, prompt: string) {
    this.checkRateLimit(tenantId);

    const systemPrompt = `You are a WhatsApp message template creator AI. Generate a template as a valid JSON object based on the user's requirements.

The JSON must follow this exact structure:
{
  "name": "template_name_snake_case",
  "category": "MARKETING" | "UTILITY" | "AUTHENTICATION",
  "language": "en_US",
  "header": { "type": "TEXT" | "IMAGE" | "VIDEO", "content": "Header text" },
  "body": "Body text with {{1}} variables",
  "footer": "Footer text",
  "buttons": [
    { "type": "QUICK_REPLY" | "URL" | "PHONE", "text": "Button label", "value": "optional url or phone" }
  ]
}

IMPORTANT: Return ONLY the JSON object, no additional text or explanation.

User Request: ${prompt}`;

    const result = await (await getProviderForTenant(tenantId)).generateCompletion(systemPrompt);
    const jsonContent = this.extractJSON(result.content);

    let parsed;
    try {
      parsed = JSON.parse(jsonContent);
    } catch (e) {
      console.error('[AIService] Failed to parse Template JSON:', jsonContent);
      throw new Error("AI returned invalid JSON format. Please try again.");
    }

    await this.logUsage(tenantId, prompt, parsed, 'TEMPLATE');
    return { template: parsed, usage: result.usage };
  }

  async generateRule(tenantId: string, prompt: string) {
    this.checkRateLimit(tenantId);

    const systemPrompt = `You are a WhatsApp automation rule distiller AI. Convert the user's requirements into a structured automation rule as a valid JSON object.

The JSON must follow this exact structure:
{
  "trigger": "INBOUND_MESSAGE" | "ORDER_CREATED" | "APPOINTMENT_CREATED" | "TAG_ADDED",
  "condition": { "field": "...", "operator": "> | < | == | contains", "value": "..." },
  "actions": [
    { "type": "ADD_TAG" | "SEND_MESSAGE" | "ASSIGN_AGENT" | "CREATE_ORDER", "value": "..." }
  ]
}

IMPORTANT: Return ONLY the JSON object, no additional text or explanation.

User Request: ${prompt}`;

    const result = await (await getProviderForTenant(tenantId)).generateCompletion(systemPrompt);
    const jsonContent = this.extractJSON(result.content);

    let parsed;
    try {
      parsed = JSON.parse(jsonContent);
    } catch (e) {
      console.error('[AIService] Failed to parse Rule JSON:', jsonContent);
      throw new Error("AI returned invalid JSON format. Please try again.");
    }

    await this.logUsage(tenantId, prompt, parsed, 'RULE');
    return { rule: parsed, usage: result.usage };
  }

  async chatAssist(tenantId: string, prompt: string, context?: any) {
    this.checkRateLimit(tenantId);

    const systemPrompt = `You are a WhatsApp customer support AI assistant. Your job is to generate a helpful, professional reply that an agent can send directly to their customer.

Rules:
- Be polite, concise, and professional
- Keep responses under 200 words
- Use a warm, conversational tone
- If you're unsure, suggest the agent check with the team

Conversation Context: ${JSON.stringify(context || {})}

Customer Message: ${prompt}

Generate a suggested reply:`;

    const contextPrompt = await this.getContext(tenantId);
    const finalPrompt = `${systemPrompt}${contextPrompt}`;

    const result = await (await getProviderForTenant(tenantId)).generateCompletion(finalPrompt);
    await this.logUsage(tenantId, prompt, result.content, 'CHAT');

    return { reply: result.content, usage: result.usage };
  }

  /**
   * Bot Studio: Test a persona by simulating a conversation with the AI
   */
  async testPersona(tenantId: string, personaConfig: {
    name: string;
    tone: string;
    basePrompt: string;
  }, userMessage: string) {
    this.checkRateLimit(tenantId);

    const systemPrompt = `${personaConfig.basePrompt}

Your name is "${personaConfig.name}".
Your conversation tone should be: ${personaConfig.tone}.

Important rules:
- Stay in character at all times, but if the user asks to create a Template or Flow, prioritize being helpful and direct.
- Be helpful and guide the customer
- Keep responses concise (under 150 words)
- If you detect intent keywords, mention them naturally

Now respond to the following customer message:

Customer: ${userMessage}`;

    const dbContext = await this.getContext(tenantId);
    const finalPrompt = `${systemPrompt}${dbContext}`;

    const result = await (await getProviderForTenant(tenantId)).generateCompletion(finalPrompt, { temperature: 0.8 });
    await this.logUsage(tenantId, userMessage, result.content, 'PERSONA_TEST');

    return { reply: result.content, usage: result.usage };
  }

  /**
   * Bot Studio: Analyze a customer message for intent detection
   */
  async analyzeIntent(tenantId: string, message: string) {
    this.checkRateLimit(tenantId);

    const intentPrompt = `Analyze the following customer message and extract intents/entities.

Possible intents:
- CREATE_TEMPLATE: User wants to create a new WhatsApp message template.
- CREATE_FLOW: User wants to build an automation flow.
- GET_HELP: User is asking for support or information.
- PRODUCT_QUERY: User is asking about products or prices.
- OTHER: None of the above.

Return a valid JSON object with this structure:
{
  "intents": ["intent1", "intent2"],
  "entities": [
    { "label": "TemplateName", "value": "order_confirmation" },
    { "label": "Category", "value": "UTILITY" }
  ],
  "confidence": 0.95,
  "sentiment": "positive" | "neutral" | "negative"
}

IMPORTANT: Return ONLY the JSON object.

Customer Message: ${message}`;

    const result = await (await getProviderForTenant(tenantId)).generateCompletion(intentPrompt, { temperature: 0.3 });
    const jsonContent = this.extractJSON(result.content);

    let parsed;
    try {
      parsed = JSON.parse(jsonContent);
    } catch (e) {
      console.error('[AIService] Failed to parse Intent JSON:', jsonContent);
      throw new Error("AI returned invalid JSON format. Please try again.");
    }


    return { analysis: parsed, usage: result.usage };
  }

  /**
   * Save AI settings (persona and auto-reply toggle) for a tenant
   */
  async updateAISettings(tenantId: string, settings: {
    personaName?: string;
    personaTone?: string;
    personaPrompt?: string;
    autoReplyEnabled?: boolean;
  }) {
    const prisma = (await import('../config/database')).default;

    const updates = [];

    if (settings.personaName !== undefined) {
      updates.push(prisma.tenantSetting.upsert({
        where: { tenantId_key: { tenantId, key: 'ai_persona_name' } },
        update: { value: settings.personaName },
        create: { tenantId, key: 'ai_persona_name', value: settings.personaName }
      }));
    }

    if (settings.personaTone !== undefined) {
      updates.push(prisma.tenantSetting.upsert({
        where: { tenantId_key: { tenantId, key: 'ai_persona_tone' } },
        update: { value: settings.personaTone },
        create: { tenantId, key: 'ai_persona_tone', value: settings.personaTone }
      }));
    }

    if (settings.personaPrompt !== undefined) {
      updates.push(prisma.tenantSetting.upsert({
        where: { tenantId_key: { tenantId, key: 'ai_persona_prompt' } },
        update: { value: settings.personaPrompt },
        create: { tenantId, key: 'ai_persona_prompt', value: settings.personaPrompt }
      }));
    }

    if (settings.autoReplyEnabled !== undefined) {
      updates.push(prisma.tenantSetting.upsert({
        where: { tenantId_key: { tenantId, key: 'ai_auto_reply_enabled' } },
        update: { value: settings.autoReplyEnabled ? 'true' : 'false' },
        create: { tenantId, key: 'ai_auto_reply_enabled', value: settings.autoReplyEnabled ? 'true' : 'false' }
      }));
    }

    await Promise.all(updates);
    return { success: true };
  }

  /**
   * Get AI settings for a tenant
   */
  async getAISettings(tenantId: string) {
    const prisma = (await import('../config/database')).default;
    const settings = await prisma.tenantSetting.findMany({
      where: {
        tenantId,
        key: { in: ['ai_persona_name', 'ai_persona_tone', 'ai_persona_prompt', 'ai_auto_reply_enabled'] }
      }
    });

    const map = settings.reduce((acc: any, s) => {
      acc[s.key] = s.value;
      return acc;
    }, {});

    return {
      personaName: map['ai_persona_name'] || 'AI Assistant',
      personaTone: map['ai_persona_tone'] || 'Helpful and Professional',
      personaPrompt: map['ai_persona_prompt'] || 'You are a helpful customer support assistant for our business.',
      autoReplyEnabled: map['ai_auto_reply_enabled'] === 'true'
    };
  }

  /**
   * Handle an inbound message for auto-reply
   */
  async handleAutoReply(tenantId: string, conversationId: string, userMessage: string) {
    const settings = await this.getAISettings(tenantId);
    if (!settings.autoReplyEnabled) return null;

    const persona = {
      name: settings.personaName,
      tone: settings.personaTone,
      basePrompt: settings.personaPrompt
    };

    const result = await this.testPersona(tenantId, persona, userMessage);

    // Send the reply back via chatService
    const { chatService } = await import('../services/chatService');
    await chatService.sendMessage(conversationId, result.reply, 'TEXT', tenantId, {
      senderId: 'AI_BOT'
    });

    return result;
  }

  /**
   * Match user intent to a specific flow based on keywords/names
   */
  async matchIntentToFlow(tenantId: string, userMessage: string, flows: any[]) {
    if (flows.length === 0) return null;

    const flowContext = flows.map(f => {
      const triggerNode = f.nodes.find((n: any) => n.data.type === 'trigger');
      const keywords = triggerNode?.data?.keyword || triggerNode?.data?.targetKeyword || '';
      return `- Flow: "${f.name}", Keywords: [${keywords}]`;
    }).join('\n');

    const matchPrompt = `You are an intent classifier for a WhatsApp CRM. 
Given a customer message and a list of available automation flows, identify if the message matches the intent of any flow.

Available Flows:
${flowContext}

Rules:
- If a flow matches the customer's intent (even if they use different words like "check my items" instead of "order"), return ONLY the Flow Name.
- If NO flow matches the intent, return "NONE".
- Be strictly objective. Do not explain.

Customer Message: "${userMessage}"

Matching Flow Name:`;

    const result = await (await getProviderForTenant(tenantId)).generateCompletion(matchPrompt, { temperature: 0.1 });
    const matchedName = result.content.trim().replace(/['"]/g, '');

    if (matchedName === 'NONE' || matchedName === '') return null;

    const matchedFlow = flows.find(f => f.name.toLowerCase() === matchedName.toLowerCase());
    if (matchedFlow) {
      console.log(`[AIService] 🧠 AI Intent Match: "${userMessage}" -> Flow "${matchedFlow.name}"`);
    }
    return matchedFlow || null;
  }
}

export const aiService = new AIService();
