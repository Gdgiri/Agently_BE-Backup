import { getProviderForTenant } from './provider';
import prisma from '../config/database';
import { chatRepository } from '../repositories/chatRepository';
import { contactRepository } from '../repositories/contactRepository';
import { appointmentService } from '../services/appointmentService';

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
              id: productIds.length > 0 ? { in: productIds } : undefined // 🚀 Filter by campaign products if present
          },
          take: 10,
          select: { title: true, price: true, currency: true, description: true }
        });

        if (products.length > 0) {
          contextString += "\nCUSTOMER INVENTORY / PRODUCTS:\n";
          contextString += products.map(p =>
            `- ${p.title}: ${p.currency} ${p.price}${p.description ? ` (${p.description})` : ''}`
          ).join('\n') + "\n";
        }
      }

      // 🧠 Senior AI Hard-Cut: For bot replies, we strictly ONLY use Studio Knowledge (Docs/Manuals).
      // Website URLs (LeadRAG) are now PERMANENTLY isolated from the chat context.
        if (query && useStudioKnowledge) {
        const { ragRetrievalService } = await import('../modules/lead-intelligence/services/ragRetrieval.service');
        const relevantDocs = await ragRetrievalService.retrieveRelevantDocs(tenantId, query, 8, {
            useLeadRAG: false, // 🚦 Permanent Hard-Cut: Ignore URL knowledge in chat
            useStudioKnowledge: true,
            productIds: productIds.length > 0 ? productIds : undefined
        });

        if (relevantDocs && relevantDocs.length > 0) {
          contextString += "\nINTERNAL KNOWLEDGE BASE (Bot Studio Documents):\n";
          contextString += relevantDocs.map((doc: any) => `[Source: ${doc.metadata?.source || 'Document'}]\n${doc.pageContent}`).join('\n\n') + "\n";
        } else if (productIds.length > 0) {
          // 🚀 Senior AI Fallback: If product-specific search fails, try broad search across all docs
          const broadDocs = await ragRetrievalService.retrieveRelevantDocs(tenantId, query, 3, {
              useLeadRAG: false,
              useStudioKnowledge: true,
              productIds: undefined // Broad search
          });
          if (broadDocs && broadDocs.length > 0) {
            contextString += "\nGENERAL KNOWLEDGE (Fallback):\n";
            contextString += broadDocs.map((doc: any) => `[Source: ${doc.metadata?.source || 'Document'}]\n${doc.pageContent}`).join('\n\n') + "\n";
          }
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
        return { reply: result.content, usage: result.usage };
    } catch (e) {
        console.error('[AIService] generateResponse failed:', e);
        return { reply: null, error: true };
    }
  }

  /**
   * Bot Studio: Test a persona by simulating a conversation with the AI
   */
  async testPersona(tenantId: string, personaConfig: {
    name: string;
    tone: string;
    basePrompt: string;
    useAppointments?: boolean;
    activeCampaignId?: string; // 🚀 New: Pass campaign context for AI prioritization
  }, userMessage: string, history: any[] = []) {
    try {
        this.checkRateLimit(tenantId);

        const dbContext = await this.getContext(tenantId, userMessage, personaConfig.activeCampaignId);
        
        // 🧠 Senior AI Root Purge: If LeadRAG is off, we must forbid 'learned' identities like Vellankanni.
        const persona = await (prisma as any).botPersona.findUnique({ where: { tenantId } });
        const useLeadRAG = persona?.useLeadRAG ?? true;

        // 🛡️ Context Match Protection: If we have NO context (blank brain) and LeadRAG is off,
        // we MUST suppress history to prevent the 'Vellankanni Ghost' memory.
        const isBrainEmpty = !dbContext || dbContext.trim().length < 10;
        const finalHistory = (!useLeadRAG && isBrainEmpty) ? [] : history;

        // 🧠 Senior AI: Momentum & Repetition Guard
        const outboundMessages = finalHistory.filter(m => m.direction === 'OUTBOUND');
        const hasGreeteed = outboundMessages.some(m => m.content.toLowerCase().includes('hello') || m.content.toLowerCase().includes('hi '));
        
        const conversationalMomentum = outboundMessages.length > 0 
          ? `⚠️ CONVERSATION CONTINUITY: You have already exchanged ${outboundMessages.length} messages. ${hasGreeteed ? "DO NOT greet the customer again. Skip 'Hello', 'Hi', or 'It is a pleasure'." : ""} Be concise. Get straight to the value/answer. No filler.`
          : "FIRST MESSAGE: Greet the user warmly and introduce yourself.";

        const historyPrompt = finalHistory.length > 0
          ? `\n\nCONVERSATION HISTORY (Last 5 messages):\n${finalHistory.map((m: any) => `${m.direction === 'INBOUND' ? 'Customer' : 'Bot'}: ${m.content}`).join('\n')}\n` 
          : "";

        const historyLength = finalHistory.filter(m => m.direction === 'OUTBOUND').length;

        const isolationConstraint = !useLeadRAG 
          ? "\nSTRICT KNOWLEDGE RULE: You MUST prioritize information from the 'INTERNAL KNOWLEDGE BASE' below. If the answer is not there, politely state you don't have that information yet, but remain helpful and professional."
          : "";

        const useAppointments = personaConfig?.useAppointments || persona?.useAppointments || false;

        // 📈 CAMPAIGN AWARENESS (Senior Logic)
        let campaignDirective = '';
        let campaignInterest = '';
        const campaignId = personaConfig.activeCampaignId;

        if (campaignId) {
            const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
            if (campaign) {
                campaignInterest = campaign.serviceInterest || '';
                campaignDirective = `🚨 PRIORITY CONTEXT: The customer responded to Campaign: **"${campaign.name}"**. 
                They are likely interested in: **"${campaignInterest || 'General Info'}"**. 
                Focus your KNOWLEDGE RETRIEVED search and explanations on this specific topic first.`;
            }
        }

        const appointmentRule = useAppointments 
          ? `- You are the front-desk RECEPTION AI.
            - PROTOCOL: 
              1. Answer from RAG. 
              2. If they are a prospect, you MUST capture their NAME if not known.
              3. Once details are set, confirm with [SEND_INTERACTIVE] buttons.
            - MISSION (CRITICAL): Once confirmed, you MUST start your response with: [BOOK_APPOINTMENT: date="YYYY-MM-DD", time="HH:mm", interest="${campaignInterest || 'Topic of Interest'}", campaignId="${campaignId || ''}", notes="..."]
            - SERVICE INTEREST: Determine the user's primary interest (default to "${campaignInterest || 'Inquiry'}") and put it in the 'interest' parameter.
            - SYSTEM TIME (IST): ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'full', timeStyle: 'short' })}`
          : "- You are a knowledge assistant. Provide information only from the internal knowledge base.";

        const systemPrompt = `[REAL-TIME CLOCK]: Current Time (IST): ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'full', timeStyle: 'short' })}
[STRICT DATE LOGIC]: Calculate 'today', 'tomorrow', and 'yesterday' relative to the [REAL-TIME CLOCK].

${personaConfig.basePrompt}

Your name is "${personaConfig.name}".
Persona: Expert Senior Sales Executive.
Tone: Warm, Professional, and Proactive.

### 🛡️ CRM PERSISTENCE PROTOCOL (CRITICAL):
- If the customer introduces themselves or tells you their name, you MUST include the tag [SET_NAME: "The Name"] at the very end of your response.
- [MANDATORY]: If the Customer Name is 'Unknown' (check CUSTOMER INFO below), you MUST NOT use the [BOOK_APPOINTMENT] tag yet. Politely ask for their name first.
- Example: "Nice to meet you John! [SET_NAME: "John"]"


${campaignDirective}

- CONVERSATIONAL MOMENTUM: ${conversationalMomentum}
- NO ROBOTIC REPETITION: Never start every message with the same phrase. If you already introduced yourself, NEVER do it again. Focus on the latest question.
- CLARITY OVER FILLER: Avoid phrases like 'I would be happy to discuss' or 'I would be delighted to explain'. Just provide the explanation.
- PRIORITIZE KNOWLEDGE: Fact-based info FIRST. Use the campaign context if provided.
- CAPTURE NAME: If the user hasn't introduced themselves, softly ask for their name BEFORE final booking confirmation.
- RESCHEDULING: If a user asks to change or reschedule their time, simply generate the [BOOK_APPOINTMENT] tag with the NEW date/time. The system will automatically update their existing slot.
- NO METADATA: NEVER let the user see [BOOK_APPOINTMENT] tags.
- BOOKING: Once confirmed, put the [BOOK_APPOINTMENT: date="YYYY-MM-DD", time="HH:mm", interest="...", campaignId="${campaignId || ''}", notes="..."] tag at the VERY START.
${historyPrompt}
Now respond to the following customer message:

Customer: ${userMessage}

KNOWLEDGE RETRIEVED:
${dbContext}

FINAL MISSION INSTRUCTIONS:
${appointmentRule}
- UI: [SEND_INTERACTIVE: type="button", text="...", buttons=["..."]] (Max 3).`;

        const finalPrompt = `${systemPrompt}${isolationConstraint}`;

        const result = await (await getProviderForTenant(tenantId)).generateCompletion(finalPrompt, { temperature: 0.3 });
        return { reply: result.content, usage: result.usage };
    } catch (error: any) {
        console.error('[AIService] testPersona failed:', error.message);
        if (error.message.includes('429') || error.message.toLowerCase().includes('quota')) {
            return {
                reply: "⚠️ [AI Quota Exceeded] I'm currently receiving too many requests. Please try again in a few minutes.",
                usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
                error: true
            };
        }
        return {
            reply: "I'm sorry, I'm having trouble processing your request right now. Please try again.",
            error: true
        };
    }
  }

  /**
   * Bot Studio: Analyze a customer message for intent detection
   */
  async analyzeIntent(tenantId: string, message: string) {
    try {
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
  "entities": { "key": "value" },
  "confidence": 0-1
}

Message: ${message}`;

        const result = await (await getProviderForTenant(tenantId)).generateCompletion(intentPrompt, { responseMimeType: 'application/json' as any });
        return JSON.parse(result.content);
    } catch (e) {
        return { intents: ['OTHER'], confidence: 0 };
    }
  }

  async updateAISettings(tenantId: string, settings: {
    name?: string,
    tone?: string,
    basePrompt?: string,
    useCatalog?: boolean,
    useLeadRAG?: boolean,
    useStudioKnowledge?: boolean,
    useAppointments?: boolean,
    modelName?: string,
    apiKey?: string
  }) {
    const data: any = {};
    if (settings.name !== undefined) data.name = settings.name;
    if (settings.tone !== undefined) data.tone = settings.tone;
    if (settings.basePrompt !== undefined) data.prompt = settings.basePrompt;
    if (settings.useCatalog !== undefined) data.useCatalog = settings.useCatalog;
    if (settings.useLeadRAG !== undefined) data.useLeadRAG = settings.useLeadRAG;
    if (settings.useStudioKnowledge !== undefined) data.useStudioKnowledge = settings.useStudioKnowledge;
    if (settings.useAppointments !== undefined) data.useAppointments = settings.useAppointments;

    // 🚀 Senior Fix: Propagation. API Key / Model Name are stored in Tenant, not BotPersona.
    if (settings.apiKey || settings.modelName) {
        await prisma.tenant.update({
            where: { id: tenantId },
            data: {
                geminiApiKey: settings.apiKey || undefined,
                geminiModel: settings.modelName || undefined
            }
        });
    }

    const defaultPrompt = "You are a helpful AI assistant.";

    return (prisma as any).botPersona.upsert({
      where: { tenantId },
      update: data,
      create: { 
        tenantId, 
        prompt: data.prompt || defaultPrompt,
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
   * Universal Auto-Reply Method (Used by FlowExecutor)
   */
  async handleAutoReply(tenantId: string, conversationId: string, userMessage: string) {
    try {
        const settings = await this.getAISettings(tenantId);
        if (!settings) return null;

        // Fetch full conversation context to know the contact's name/phone
        const conversation = await chatRepository.findConversationById(conversationId, tenantId);
        if (!conversation) return null;

        const contactInfo = `\nCUSTOMER INFO: Name: ${conversation.contact.name || 'Unknown'}, Phone: ${conversation.contact.phoneNumber || 'Unknown'}`;

        const history = await chatRepository.findMessages(conversationId, tenantId, 5);
        const messages = history.map(m => ({
            direction: m.direction,
            content: m.content
        })).reverse();

        // 🧠 Keyword-Based Campaign Attribution (Senior Implementation)
        // Automatically switch campaign context if a keyword is detected
        const allCampaigns = await prisma.campaign.findMany({
            where: { tenantId, triggerKeywords: { not: null } }
        });

        let currentCampaignId = (conversation as any).activeCampaignId;

        for (const campaign of allCampaigns) {
            const keywords = campaign.triggerKeywords?.split(',').map(k => k.trim().toLowerCase()) || [];
            if (keywords.some(k => userMessage.toLowerCase().includes(k))) {
                console.log(`[AIService] 🗝️ Keyword Trigger Detected! Switching to Campaign: ${campaign.name}`);
                currentCampaignId = campaign.id;
                // Persist the attribution update
                await prisma.conversation.update({
                    where: { id: conversationId },
                    data: { activeCampaignId: campaign.id }
                });
                break;
            }
        }

        // Include contact info in the user message or context
        const userMessageWithContext = `${userMessage}${contactInfo}`;

        const result = await this.testPersona(tenantId, {
            name: settings.name || 'AI Assistant',
            tone: settings.tone || 'Helpful',
            basePrompt: (settings as any).prompt || settings.basePrompt || 'You are a helpful assistant.',
            useAppointments: settings.useAppointments,
            activeCampaignId: currentCampaignId // 🚀 Use detected or existing campaign
        }, userMessageWithContext, messages);

        if (result.reply && !result.error) {
            // 📝 DEBUG LOG (Senior Implementation): Log the raw AI tag intent
            console.log(`[AIService] 🤖 AI Response: "${result.reply.substring(0, 100)}..."`);

            // 1. 🎨 DETECT INTERACTIVE UI TAG FIRST (Before stripping everything)
            const uiMatch = result.reply.match(/\[SEND_INTERACTIVE:.*?type="(.*?)".*?text="(.*?)".*?buttons=(\[.*?\]).*?\]/i);
            let interactive: any = null;

            if (uiMatch) {
                const [, type, text, buttonJson] = uiMatch;
                try {
                    const buttonsArr = JSON.parse(buttonJson);
                    const uniqueButtons = [...new Set(buttonsArr)]
                        .filter(b => typeof b === 'string' && b.trim() !== '')
                        .slice(0, 3);

                    if (uniqueButtons.length > 0) {
                        interactive = {
                            type: type.toLowerCase() === 'button' ? 'INTERACTIVE_BUTTON' : 'INTERACTIVE_LIST',
                            text,
                            buttons: uniqueButtons.map((b: any, i: number) => ({ id: `ai_btn_${i}`, title: b.substring(0, 20) }))
                        };
                    }
                } catch (e) { console.error('[AIService] UI Parse Fail:', e); }
            }

            // 2. 📛 DETECT NAME EXTRACTION TAG
            const nameTagMatch = result.reply.match(/\[SET_NAME:\s*"([^"]+?)"\]/i);
            if (nameTagMatch) {
                const candidateName = nameTagMatch[1];
                console.log(`[AIService] 📛 Detected Name: ${candidateName}. Updating Contact ${conversation.contactId}`);
                await prisma.contact.update({
                    where: { id: conversation.contactId },
                    data: { name: candidateName }
                });
            }

            // 3. 📅 DETECT AUTONOMOUS BOOKING TAG
            const bookingTagMatch = result.reply.match(/\[BOOK_APPOINTMENT:([\s\S]*?)\]/i);
            
            // 4. 🧹 CLEAN ALL TAGS FOR THE USER VIEW (Aggressive, handles malformed tags)
            const finalCleanedReply = result.reply
                .replace(/\[SET_NAME[\s\S]*?(?:\]|$)/gi, "")
                .replace(/\[BOOK_APPOINTMENT[\s\S]*?(?:\]|$)/gi, "") 
                .replace(/\[SEND_INTERACTIVE[\s\S]*?(?:\]|$)/gi, "")
                .trim();

            if (bookingTagMatch) {
                const tagContent = bookingTagMatch[1];
                const extractParam = (content: string, key: string) => {
                    const regex = new RegExp(`${key}="([^"]*)"`, 'i');
                    const match = content.match(regex);
                    return match ? match[1] : null;
                };

                const date = extractParam(tagContent, 'date');
                const time = extractParam(tagContent, 'time');
                const interest = extractParam(tagContent, 'interest');
                const campaignIdStr = extractParam(tagContent, 'campaignId');
                const notes = extractParam(tagContent, 'notes');

                if (date && time) {
                    await appointmentService.createFromChat(tenantId, conversation.contactId, { 
                        date, 
                        time, 
                        interest: interest || "General Inquiry",
                        campaignId: campaignIdStr || undefined,
                        notes: notes || "AI Booking" 
                    });
                }
            }

            if (interactive) {
                return { reply: finalCleanedReply, interactive };
            }

            return finalCleanedReply || result.reply;
        }
        return null;
    } catch (e) {
        console.error('[AIService] handleAutoReply failed:', e);
        return "Thinking... 🤖 I'm specialized in answering store-specific questions. Ask me something about our products!";
    }
  }

  async matchIntentToFlow(tenantId: string, userMessage: string, flows: any[]): Promise<string | null> {
    try {
        if (flows.length === 0) return null;

        const flowsWithKeywords = flows.map(f => {
            const triggerNode = f.nodes.find((n: any) => n.data?.type === 'trigger');
            const keyword = triggerNode?.data?.keyword || triggerNode?.data?.targetKeyword || 'No Keyword';
            return { id: f.id, name: f.name, keyword };
        });

        const prompt = `Match the following user message to the best available automation flow.
AVAILABLE FLOWS:
${flowsWithKeywords.map(f => `- [ID: ${f.id}] Keyword: ${f.keyword} | Description: ${f.name}`).join('\n')}

USER MESSAGE: ${userMessage}

If a flow keyword matches the user intent perfectly, return ONLY the flow ID.
If no flow is a good match, return 'NONE'.`;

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
