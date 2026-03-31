import { getProviderForTenant } from './provider';
import prisma from '../config/database';
import { chatRepository } from '../repositories/chatRepository';
import { contactRepository } from '../repositories/contactRepository';
import { appointmentService } from '../services/appointmentService';
import { omniAppService } from '../modules/omni-brain/services/omniApp.service';

export class AIService {
  private rateLimits: Map<string, { count: number, resetAt: number }> = new Map();

  private checkRateLimit(tenantId: string) {
    const now = Date.now();
    const limit = this.rateLimits.get(tenantId);

    if (limit && now < limit.resetAt) {
      if (limit.count >= 50) {
        throw new Error('Tenant rate limit exceeded. Please try again later.');
      }
      limit.count++;
    } else {
      this.rateLimits.set(tenantId, { count: 1, resetAt: now + 60000 });
    }
  }

  async getContext(tenantId: string, query?: string, activeCampaignId?: string) {
    let contextString = "";
    
    try {
      const persona = await (prisma as any).botPersona.findUnique({
          where: { tenantId }
      });

      const useCatalog = persona?.useCatalog ?? true;
      const useStudioKnowledge = persona?.useStudioKnowledge ?? true;

      let productIds: string[] = [];

      // 🧠 Senior AI Discovery: Always fetch a bit of general company info first
      if (useStudioKnowledge) {
        const { ragRetrievalService } = await import('../modules/lead-intelligence/services/ragRetrieval.service');
        const companyOverview = await ragRetrievalService.retrieveRelevantDocs(tenantId, "General services pricing products company overview", 2, {
            useLeadRAG: false,
            useStudioKnowledge: true
        });
        if (companyOverview && companyOverview.length > 0) {
          contextString += "\n🏢 BUSINESS GENERAL KNOWLEDGE:\n" + companyOverview.map((doc: any) => doc.pageContent).join('\n') + "\n";
        }
      }

      if (activeCampaignId) {
          const campaign = await (prisma as any).campaign.findUnique({
              where: { id: activeCampaignId },
              include: { products: { select: { id: true } } }
          });
          if (campaign?.products && campaign.products.length > 0) {
              productIds = campaign.products.map((p: any) => p.id);
          }
      }

      // 1. Fetch Product Context (Conditional)
      if (useCatalog) {
        const products = await prisma.product.findMany({
          where: { 
              tenantId, 
              status: 'ACTIVE',
              id: productIds.length > 0 ? { in: productIds } : undefined 
          },
          take: 10,
          select: { title: true, price: true, currency: true, description: true, imageUrl: true }
        });

        if (products.length > 0) {
          contextString += "\n🛍️ CUSTOMER INVENTORY / PRODUCTS (USE THE IMAGE URLS IN YOUR REPLIES):\n";
          contextString += products.map(p =>
            `- ${p.title}: ${p.currency} ${p.price}${p.description ? ` (${p.description})` : ''} [IMAGE: ${p.imageUrl || 'No Img'}]`
          ).join('\n') + "\n";
        }
      }

      if (query && useStudioKnowledge) {
        const { ragRetrievalService } = await import('../modules/lead-intelligence/services/ragRetrieval.service');
        
        const allProducts = await prisma.product.findMany({
            where: { tenantId, status: 'ACTIVE' },
            select: { id: true, title: true }
        });

        const activeProductIds = allProducts
            .filter(p => query.toLowerCase().includes(p.title.toLowerCase()))
            .map(p => p.id);
        
        const finalFilterProductIds = activeProductIds.length > 0 ? activeProductIds : (productIds.length > 0 ? productIds : undefined);

        const relevantDocs = await ragRetrievalService.retrieveRelevantDocs(tenantId, query, 8, {
            useLeadRAG: false,
            useStudioKnowledge: true,
            productIds: finalFilterProductIds
        });

        if (relevantDocs && relevantDocs.length > 0) {
          contextString += "\nINTERNAL KNOWLEDGE BASE (Bot Studio Documents):\n";
          contextString += relevantDocs.map((doc: any) => `[Source: ${doc.metadata?.source || 'Document'}]\n${doc.pageContent}`).join('\n\n') + "\n";
        }
      }
    } catch (e) {
      console.error('[AIService] Context retrieval failed:', e);
    }

    return contextString;
  }

  async generateResponse(tenantId: string, systemPrompt: string, userPrompt: string, activeCampaignId?: string) {
    try {
        this.checkRateLimit(tenantId);
        const dbContext = await this.getContext(tenantId, userPrompt, activeCampaignId);
        const finalPrompt = `${systemPrompt}\n\nCONTEXT:\n${dbContext}\n\nUser: ${userPrompt}`;

        const result = await (await getProviderForTenant(tenantId)).generateCompletion(finalPrompt);

        let processedReply = result.content;
        processedReply = processedReply.replace(/\[CREATE_ORDER:.*?\]/gi, '').trim();
        processedReply = processedReply.replace(/\[BOOK_APPOINTMENT:.*?\]/gi, '').trim();

        return { reply: processedReply, usage: result.usage };
    } catch (e) {
        console.error('[AIService] generateResponse failed:', e);
        return { reply: null, error: true };
    }
  }

  /**
   * Bot Studio: Test a persona by simulating a conversation with the AI
   * Refactored for JSON Mode & Stateless Operation
   */
  async testPersona(tenantId: string, personaConfig: {
    name: string;
    tone: string;
    basePrompt: string;
    useAppointments?: boolean;
    activeCampaignId?: string;
    customerName?: string;
    customerAddress?: string;
    customerPhone?: string;
    contactId?: string;
  }, userMessage: string, history: any[] = []) {
    try {
        this.checkRateLimit(tenantId);
        const dbContext = await this.getContext(tenantId, userMessage, personaConfig.activeCampaignId);
        
        let orderHistory = "";
        if (personaConfig.contactId) {
            const recentOrders = await prisma.order.findMany({
                where: { contactId: personaConfig.contactId },
                orderBy: { createdAt: 'desc' },
                take: 3,
                include: { items: true }
            });

            if (recentOrders.length > 0) {
                orderHistory = "\n--- CUSTOMER ORDER HISTORY ---\n";
                orderHistory += recentOrders.map(o => 
                    `- Order ID: ${o.id.substring(0,8)} | Date: ${o.createdAt.toLocaleDateString()} | Status: ${o.status} | Total: ${o.totalAmount}\n  Items: ${o.items.map((i: any) => `${i.productName} (x${i.quantity})`).join(', ')}`
                ).join('\n');
                orderHistory += "\n------------------------------\n";
            }
        }
        
        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        let paymentPolicy = "\n--- PAYMENT & ADVANCE POLICY ---\n";
        if (tenant) {
            paymentPolicy += `Currency: ${tenant.currency}\n`;
            if (tenant.requiresBookingAdvance) paymentPolicy += `- Appointment Booking: Requires an advance of ${tenant.bookingAdvanceAmount}\n`;
            if (tenant.requiresOrderAdvance) paymentPolicy += `- Product Orders: Requires an advance of ${tenant.orderAdvanceAmount}\n`;
            if (tenant.paymentInstructions) paymentPolicy += `Payment Instructions: ${tenant.paymentInstructions}\n`;
        }
        paymentPolicy += "--------------------------------\n";

        const coreSystemRules = `
### ROLE: YOU ARE A HUMAN SALES ASSISTANT.
- NEVER mention AI.
- GOALS: (1) CLOSE ORDER, (2) CLOSE APPOINTMENT.

### 🧠 CONVERSATION STRATEGY:
#### 🟢 STAGE 1: SMART INTRO (ONLY ON GREETING/UNCLEAR)
- If NO clear intent -> Give short intro from RAG. 
❌ DO NOT mention specific products or assume interest yet.

#### 🟡 STAGE 2: INTENT UNDERSTANDING
- If category mentioned -> show category options.
- If specific product info requested -> brief explanation + [Send buttons for ORDER/VISIT].

### 🚨 STRICT OPERATIONAL RULES:
1. NO REPEAT: NEVER ask the same question twice. If data (product, date, time) is in history, proceed.
2. DECISION LOCK: Once flow is locked (ORDER vs APPOINTMENT), NEVER ask "order or visit?" again.

### 🧾 OUTPUT FORMAT (JSON ONLY):
Return EXACTLY this JSON structure:
{
  "message": "text to send",
  "action": "NONE | ORDER_CREATED | APPOINTMENT_CREATED",
  "flow": "NONE | ORDER | APPOINTMENT",
  "step": "CURRENT_STEP_NAME",
  "interactive": {
    "type": "button | list | product_card",
    "text": "Header text",
    "buttons": ["Option 1", "Option 2"],
    "items": [{"id": "...", "title": "...", "price": "...", "image": "..."}]
  },
  "data": { "product": "name", "date": "YYYY-MM-DD", "time": "HH:MM" }
}
`;

        const contactInfoStr = `\nCUSTOMER NAME: ${personaConfig.customerName || 'Friend'}\n------------------------------\n`;

        const finalPrompt = `
${coreSystemRules}

--- CUSTOMER CONTEXT ---
${contactInfoStr}

--- KNOWLEDGE RETRIEVED (RETRIEVAL-AUGMENTED GENERATION) ---
${dbContext}
${orderHistory}
${paymentPolicy}

--- CONVERSATION HISTORY (Last 10 turns) ---
${history.map((m: any) => `${m.direction === 'INBOUND' ? 'Customer' : 'Bot'}: ${m.content}`).join('\n')}
---------------------------

LATEST USER MESSAGE: ${userMessage}
`;

        try {
            const provider = await getProviderForTenant(tenantId);
            const completion = await provider.generateCompletion(finalPrompt, { temperature: 0.1 });
            const raw = completion.content.trim();
            
            // Forensic logging
            try { 
                const fs = require('fs');
                const path = 'd:/BST/Agently/tmp/ai-debug.log';
                if (!fs.existsSync('d:/BST/Agently/tmp')) fs.mkdirSync('d:/BST/Agently/tmp', { recursive: true });
                fs.appendFileSync(path, `[${new Date().toISOString()}] JSON RAW: ${raw}\n`); 
            } catch(e) {}
            
            const jsonStart = raw.indexOf('{');
            const jsonEnd = raw.lastIndexOf('}');
            if (jsonStart !== -1 && jsonEnd !== -1) {
                const jsonText = raw.substring(jsonStart, jsonEnd + 1);
                const parsed = JSON.parse(jsonText);
                return { 
                    reply: parsed.message, 
                    action: parsed.action,
                    flow: parsed.flow,
                    step: parsed.step,
                    interactive: parsed.interactive,
                    data: parsed.data
                };
            }
            
            return { reply: raw }; 
        } catch (error: any) {
            console.error('[AIService] AI Error:', error);
            return { reply: "I'm sorry, I'm having a bit of trouble right now.", error: true };
        }
    } catch (e: any) {
        console.error('[AIService] testPersona failed:', e);
        return { reply: "Error processing request.", error: true };
    }
  }

  async analyzeIntent(tenantId: string, message: string) {
    try {
        this.checkRateLimit(tenantId);
        const intentPrompt = `Analyze intent: ${message}\nReturn JSON: { "intents": [], "entities": {}, "confidence": 0 }`;
        const result = await (await getProviderForTenant(tenantId)).generateCompletion(intentPrompt, { responseMimeType: 'application/json' as any });
        return JSON.parse(result.content);
    } catch (e) {
        return { intents: ['OTHER'], confidence: 0 };
    }
  }

  async updateAISettings(tenantId: string, settings: any) {
    const data: any = {};
    if (settings.name !== undefined) data.name = settings.name;
    if (settings.tone !== undefined) data.tone = settings.tone;
    if (settings.basePrompt !== undefined) data.prompt = settings.basePrompt;
    if (settings.useCatalog !== undefined) data.useCatalog = settings.useCatalog;
    if (settings.useLeadRAG !== undefined) data.useLeadRAG = settings.useLeadRAG;
    if (settings.useStudioKnowledge !== undefined) data.useStudioKnowledge = settings.useStudioKnowledge;
    if (settings.useAppointments !== undefined) data.useAppointments = settings.useAppointments;

    if (settings.apiKey || settings.modelName) {
        await prisma.tenant.update({
            where: { id: tenantId },
            data: {
                geminiApiKey: settings.apiKey || undefined,
                geminiModel: settings.modelName || undefined
            }
        });
    }

    return (prisma as any).botPersona.upsert({
      where: { tenantId },
      update: data,
      create: { 
        tenantId, 
        prompt: data.prompt || "You are a helpful AI assistant.",
        ...data 
      }
    });
  }

  async getAISettings(tenantId: string) {
    return (prisma as any).botPersona.findUnique({
      where: { tenantId }
    });
  }

  /**
   * Universal Auto-Reply Method (Refactored for Omni-Brain Stateless Architecture)
   */
  async handleAutoReply(tenantId: string, conversationId: string, userMessage: string) {
    try {
        const settings = await this.getAISettings(tenantId);
        if (!settings) return null;

        const conversation = await chatRepository.findConversationById(conversationId, tenantId);
        if (!conversation) return null;

        const c = conversation.contact as any;

        // 🧠 History-Based State Reconstruction (Stateless Architecture)
        // Fetch last 10 messages for deeper context understanding
        const history = await chatRepository.findMessages(conversationId, tenantId, 10);
        const messages = history.map(m => ({
            direction: m.direction,
            content: m.content
        })).reverse();

        // 🟢 Reset Logic: Greetings reset the mental flow
        const isGreeting = userMessage.toLowerCase().match(/^(hi|hello|hai|hey|good morning|hola)$/i);
        const effectiveHistory = isGreeting ? [] : messages;

        // 🧠 Strategic Campaign Attribution
        const allCampaigns = await prisma.campaign.findMany({
            where: { tenantId, triggerKeywords: { not: null } }
        });

        let currentCampaignId = (conversation as any).activeCampaignId;
        for (const campaign of allCampaigns) {
            const keywords = campaign.triggerKeywords?.split(',').map(k => k.trim().toLowerCase()) || [];
            if (keywords.some(k => userMessage.toLowerCase().includes(k))) {
                currentCampaignId = campaign.id;
                await prisma.conversation.update({
                    where: { id: conversationId },
                    data: { activeCampaignId: campaign.id }
                });
                break;
            }
        }

        // ⚡ Deterministic Skip Logic: If user confirms appointment data in response to a bot ask
        const lastBotMessage = messages.length > 0 && messages[messages.length-1].direction === 'OUTBOUND' 
            ? messages[messages.length-1].content.toLowerCase() : "";
        
        const isDateInMsg = userMessage.match(/\d{1,2}(st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|tomorrow|today|day after|on\s+\w+/i);
        const isTimeInMsg = userMessage.match(/\d{1,2}(:\d{2})?\s*(am|pm)/i);

        if (lastBotMessage.includes("time") && (isDateInMsg || isTimeInMsg)) {
             console.log("[AIService] ⚡ Deterministic Data Capture Detected. Proceeding to confirmation.");
             // We let the AI handle the confirmation but with high awareness
        }

        const result = await this.testPersona(tenantId, {
            name: settings.name || 'AI Assistant',
            tone: settings.tone || 'Helpful',
            basePrompt: (settings as any).prompt || settings.basePrompt || 'You are a human sales assistant.',
            useAppointments: settings.useAppointments,
            activeCampaignId: currentCampaignId,
            customerName: c.name,
            customerAddress: c.address,
            customerPhone: c.phoneNumber,
            contactId: c.id
        }, userMessage, effectiveHistory);

        if (result.reply && !result.error) {
            // 1. Process Actions
            if (result.action === 'ORDER_CREATED' && result.data?.product) {
                const total = parseFloat(result.data.price || "0");
                const localOrder = await prisma.order.create({
                    data: {
                        tenantId,
                        contactId: conversation.contactId,
                        totalAmount: total,
                        status: 'CONFIRMED_VIA_AI',
                        items: { create: [{ productName: result.data.product, quantity: 1, price: total }] }
                    }
                });
                await omniAppService.triggerAction(tenantId, 'CREATE_ORDER', { 
                    contactId: conversation.contactId, 
                    items: result.data.product,
                    total: total.toString(),
                    localOrderId: localOrder.id
                });
            } else if (result.action === 'APPOINTMENT_CREATED' && result.data?.date) {
                await appointmentService.createFromChat(tenantId, conversation.contactId, { 
                    date: result.data.date, 
                    time: result.data.time || "10:00 AM", 
                    interest: result.data.product || "Visit"
                });
                await omniAppService.triggerAction(tenantId, 'CREATE_APPOINTMENT', { 
                    contactId: conversation.contactId, 
                    date: result.data.date, 
                    time: result.data.time || "10:00 AM"
                });
            }

            // 2. Format UI Response
            let interactive: any = null;
            if (result.interactive) {
                const ui = result.interactive;
                if (ui.type === 'product_card' && ui.items) {
                    interactive = { type: 'PRODUCT_CARD', text: ui.text, items: ui.items.slice(0, 3) };
                } else if (ui.buttons) {
                    if (ui.type === 'button') {
                        interactive = {
                            type: 'INTERACTIVE_BUTTON',
                            text: (ui.text || "Selection").substring(0, 1024),
                            buttons: ui.buttons.slice(0, 3).map((b: string, i: number) => ({ 
                                id: `ai_btn_${i}`, 
                                title: b.substring(0, 20) 
                            }))
                        };
                    } else if (ui.buttons && ui.buttons.length > 0) {
                        interactive = {
                            type: 'INTERACTIVE_LIST',
                            text: (ui.text || "Selection").substring(0, 1024),
                            buttonName: "Options",
                            sections: [{
                                title: "Selection",
                                rows: ui.buttons.slice(0, 10).map((b: string, i: number) => ({
                                    id: `ai_row_${i}`,
                                    title: b.substring(0, 24)
                                }))
                            }]
                        };
                    } else {
                        // Fallback to text if interactive was requested but no buttons were provided
                        return { reply: result.reply };
                    }
                }
            }

            return interactive ? { reply: result.reply, interactive } : result.reply;
        }

        return null;
    } catch (e: any) {
        console.error(`[AIService] handleAutoReply Crash:`, e);
        return "Thinking... 🤖 I'm here. How can I help?";
    }
  }

  async generateFlow(tenantId: string, prompt: string) {
    try {
        const sysPrompt = "You are an expert at building automation flows. Return a JSON structure for a flow.";
        const result = await (await getProviderForTenant(tenantId)).generateCompletion(`${sysPrompt}\n\nPrompt: ${prompt}`);
        return { content: result.content };
    } catch (e) { return { error: true }; }
  }

  async generateTemplate(tenantId: string, prompt: string) {
    try {
        const sysPrompt = "Return a JSON WhatsApp template based on the following.";
        const result = await (await getProviderForTenant(tenantId)).generateCompletion(`${sysPrompt}\n\nPrompt: ${prompt}`);
        return { content: result.content };
    } catch (e) { return { error: true }; }
  }

  async generateRule(tenantId: string, prompt: string) {
    try {
        const sysPrompt = "Return a set of business rules or logic based on the prompt.";
        const result = await (await getProviderForTenant(tenantId)).generateCompletion(`${sysPrompt}\n\nPrompt: ${prompt}`);
        return { content: result.content };
    } catch (e) { return { error: true }; }
  }

  async chatAssist(tenantId: string, prompt: string, context: string) {
    try {
        const sysPrompt = `Human: ${prompt}\nContext: ${context}\nAssistant:`;
        const result = await (await getProviderForTenant(tenantId)).generateCompletion(sysPrompt);
        return { reply: result.content };
    } catch (e) { return { error: true }; }
  }

  async matchIntentToFlow(tenantId: string, userMessage: string, flows: any[]): Promise<string | null> {
    try {
        if (flows.length === 0) return null;
        const prompt = `Match intent: ${userMessage} to flows. Return flow ID or NONE.`;
        const result = await (await getProviderForTenant(tenantId)).generateCompletion(prompt);
        const matchedId = result.content.trim();
        const validFlow = flows.find(f => f.id === matchedId);
        return validFlow ? validFlow.id : null;
    } catch (e) {
        return null;
    }
  }
}

export const aiService = new AIService();
