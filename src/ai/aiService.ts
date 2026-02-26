
import { aiProvider } from './provider';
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

    const result = await aiProvider.generateCompletion(systemPrompt);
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

    const result = await aiProvider.generateCompletion(systemPrompt);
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

    const result = await aiProvider.generateCompletion(systemPrompt);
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

    const result = await aiProvider.generateCompletion(systemPrompt);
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
- Stay in character at all times
- Be helpful and guide the customer
- Keep responses concise (under 150 words)
- If you detect intent keywords, mention them naturally

Now respond to the following customer message:

Customer: ${userMessage}`;

    const result = await aiProvider.generateCompletion(systemPrompt, { temperature: 0.8 });
    await this.logUsage(tenantId, userMessage, result.content, 'PERSONA_TEST');

    return { reply: result.content, usage: result.usage };
  }

  /**
   * Bot Studio: Analyze a customer message for intent detection
   */
  async analyzeIntent(tenantId: string, message: string) {
    this.checkRateLimit(tenantId);

    const intentPrompt = `Analyze the following customer message and extract intents/entities.

Return a valid JSON object with this structure:
{
  "intents": ["intent1", "intent2"],
  "entities": [
    { "label": "Budget", "value": "$800k" },
    { "label": "Location", "value": "Downtown" }
  ],
  "confidence": 0.95,
  "sentiment": "positive" | "neutral" | "negative"
}

IMPORTANT: Return ONLY the JSON object.

Customer Message: ${message}`;

    const result = await aiProvider.generateCompletion(intentPrompt, { temperature: 0.3 });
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
}

export const aiService = new AIService();
