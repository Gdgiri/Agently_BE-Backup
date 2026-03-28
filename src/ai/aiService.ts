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
              id: productIds.length > 0 ? { in: productIds } : undefined // 🚀 Filter by campaign products if present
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

      // 🧠 Senior AI Hard-Cut: For bot replies, we strictly ONLY use Studio Knowledge (Docs/Manuals).
      // Website URLs (LeadRAG) are now PERMANENTLY isolated from the chat context.
      if (query && useStudioKnowledge) {
        const { ragRetrievalService } = await import('../modules/lead-intelligence/services/ragRetrieval.service');
        
        // 🚀 Senior AI Strategy: Deductive Product Context
        // If the query mentions a product or the campaign has products, we focus on them.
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
        } else if (finalFilterProductIds) {
          // Fallback to broad search if specific product search fails
          const broadDocs = await ragRetrievalService.retrieveRelevantDocs(tenantId, query, 3, {
              useLeadRAG: false,
              useStudioKnowledge: true,
              productIds: undefined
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
        // Restore original method state

        // 4. 📦 DETECT ORDER TAG (Note: Disabled in this scope to prevent 'CREATE_ORDER' undefined error)
        /*
        const orderMatch = result.content.match(/\[CREATE_ORDER:\s*items="(.*?)"\s*,\s*total="(.*?)"\s*,\s*address="(.*?)"(?:\s*,\s*notes="(.*?)")?\s*\]/i);
        if (orderMatch) {
            const [, items, total, address, notes] = orderMatch;
            console.log(`[AIService] 📦 Detected Order in generateResponse: ${items}`);
        }
        */

        // 3. 📅 DETECT APPOINTMENT TAG
        const appointmentMatch = result.content.match(/\[BOOK_APPOINTMENT:\s*date="(.*?)"\s*,\s*time="(.*?)"\s*,\s*interest="(.*?)"(?:\s*,\s*notes="(.*?)")?\s*\]/i);
        if (appointmentMatch) {
            const [, date, time, interest, notes] = appointmentMatch;
            // Note: `conversation` and `contact` are not available in this method's scope.
            // This logic might need to be moved to a higher-level service that has access to conversation context.
            // For now, we'll just log and remove the tag.
            console.log(`[AIService] 📅 Detected Appointment: ${date} ${time} for tenant ${tenantId}`);
            // await appointmentService.createAppointment({
            //     tenantId,
            //     contactId: conversation.contact.id, // `conversation` is undefined here
            //     date,
            //     time,
            //     interest,
            //     notes
            // });
        }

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
   */
  async testPersona(tenantId: string, personaConfig: {
    name: string;
    tone: string;
    basePrompt: string;
    useAppointments?: boolean;
    activeCampaignId?: string; // 🚀 New: Pass campaign context for AI prioritization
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
        
        // 🧠 Senior AI Root Purge: If LeadRAG is off, we must forbid 'learned' identities like Vellankanni.
        const persona = await (prisma as any).botPersona.findUnique({ where: { tenantId } });
        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        
        let paymentPolicy = "\n--- PAYMENT & ADVANCE POLICY ---\n";
        if (tenant) {
            paymentPolicy += `Currency: ${tenant.currency}\n`;
            if (tenant.requiresBookingAdvance) {
                paymentPolicy += `- Appointment Booking: Requires an advance of ${tenant.bookingAdvanceAmount}\n`;
            }
            if (tenant.requiresOrderAdvance) {
                paymentPolicy += `- Product Orders: Requires an advance of ${tenant.orderAdvanceAmount}\n`;
            }
            if (tenant.paymentInstructions) {
                paymentPolicy += `Payment Instructions: ${tenant.paymentInstructions}\n`;
            }
        }
        paymentPolicy += "--------------------------------\n";

        const useLeadRAG = persona?.useLeadRAG ?? true;

        // 🛡️ Context Match Protection: If we have NO context (blank brain) and LeadRAG is off,
        // we MUST suppress history to prevent the 'Vellankanni Ghost' memory.
        const isBrainEmpty = !dbContext || dbContext.trim().length < 10;
        const finalHistory = (!useLeadRAG && isBrainEmpty) ? [] : history;

        // 🧠 Senior AI: Momentum & Repetition Guard
        const outboundMessages = finalHistory.filter(m => m.direction === 'OUTBOUND');
        const hasGreeted = outboundMessages.some(m => m.content.toLowerCase().includes('hello') || m.content.toLowerCase().includes('hi '));
        const hasShownProducts = outboundMessages.some(m => m.content.includes('🛍️') || m.content.includes('[IMAGE:'));
        
        const conversationalMomentum = outboundMessages.length > 0 
          ? `⚠️ CONVERSATION CONTINUITY: You have already exchanged ${outboundMessages.length} messages. 
             ${hasGreeted ? "STRICT: DO NOT GREET again." : ""} 
             ${hasShownProducts ? "STRICT: PRODUCT INFO ALREADY SHARED. NEVER repeat details, prices, or images. Move to closing." : ""}
             Be extremely concise. No repetition.`
          : "FIRST MESSAGE: Say hi and ONLY introduce the company. DO NOT mention specific products, prices, or orders yet.";

        const historyPrompt = finalHistory.length > 0
          ? `\n\n--- CONVERSATION HISTORY ---\n${finalHistory.map((m: any) => `${m.direction === 'INBOUND' ? 'Customer' : 'Bot'}: ${m.content}`).join('\n')}\n---------------------------\n` 
          : "";

        const useAppointments = personaConfig?.useAppointments || false;
        
        // 🧪 Smart Human Sales Assistant Protocol
        const salesProtocol = `
- SMART SALES PROTOCOL (ABSOLUTE):
  0. INTRO FIRST: In the first response or greeting, ONLY introduce the business using "🏢 BUSINESS GENERAL KNOWLEDGE". DO NOT mention specific products, prices, or order links yet. Just welcome them and tell them who we are.
  1. CONCISE: Keep replies short and human. Use plain text for normal talk.
  2. PRODUCT RECS: Only recommend specific products/prices AFTER the intro and ONLY when asked ("what laptops do you have?", "prices?", etc).
  3. INTERACTIVE UI: For products, use ONLY: [SEND_INTERACTIVE: type="product_card", text="Available products", items=[{"title": "...", "price": "...", "image": "...", "id": "..."}]]
  4. LIMITS: Max 3 products. Always include image URL.
  5. NO PLAIN TEXT EXPLANATION: Do not describe products in text when using the interactive tag.
  6. PROACTIVE: Guide user to purchase or next action immediately after info.
  7. NO REPETITION: Do not repeat products or greetings once shared.
  8. TRIGGERS: If they say ok/yes/confirm, use [CREATE_ORDER]. If they want to visit, use [BOOK_APPOINTMENT]. 
     IMPORTANT: Before using [CREATE_ORDER] or [BOOK_APPOINTMENT], you MUST check the 'PAYMENT & ADVANCE POLICY' above. If an advance is required, you MUST inform the customer and ask for their confirmation or proof of payment first.
  9. CONFIRMATIONS: Always include a brief human acknowledgement (e.g., "Got it!", "Sure!", "Done.") alongside tags. NEVER respond with only a tag.
  10. ORDER HISTORY: If they ask about past or current orders, use the provided CUSTOMER ORDER HISTORY to answer.`;

        // 📛 Reconstruct Identity Info (Senior AI Context)
        const contactInfo = `\nCUSTOMER NAME: ${personaConfig.customerName || 'Friend'}\nDELIVERY ADDRESS: ${personaConfig.customerAddress || 'Unknown'}\nCUSTOMER PHONE: ${personaConfig.customerPhone || 'Unknown'}`;

        const finalPrompt = `
--- MANDATORY IDENTITY INFO ---
${contactInfo}
------------------------------

### SYSTEM MISSION: 
${personaConfig.basePrompt}
Your name is "${personaConfig.name}". You are a HUMAN sales representative. NEVER MENTION AI.

### 🛡️ HUMAN SALES PROTOCOL (ABSOLUTE):
${conversationalMomentum}
${salesProtocol}

### KNOWLEDGE RETRIEVED:
${dbContext}
${orderHistory}
${paymentPolicy}

### LATEST MESSAGE FROM CUSTOMER:
${userMessage}

FINAL MISSION: 
1. If user confirms (ok/yes/confirm), TRIGGER: [CREATE_ORDER: items="...", total="..."].
2. If user paid, TRIGGER: [CREATE_ORDER: items="...", total="...", notes="Advance Paid"].
3. NEVER repeat info. Be fast.`;

        const result = await (await getProviderForTenant(tenantId)).generateCompletion(finalPrompt, { temperature: 0.1 });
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

        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        if (!tenant) return null;

        // Fetch full conversation context to know the contact's name/phone
        const conversation = await chatRepository.findConversationById(conversationId, tenantId);
        if (!conversation) return null;

        const t = tenant as any;
        const c = conversation.contact as any;
        const contactInfo = `\n--- MANDATORY IDENTITY INFO ---\nCUSTOMER NAME: ${c.name || 'Unknown'}\nDELIVERY ADDRESS: ${c.address || 'Unknown'}\nCUSTOMER PHONE: ${c.phoneNumber || 'Unknown'}\n------------------------------\n\n### OMNI-BRAIN BUSINESS SETTINGS (DO NOT USE CURRENCY SYMBOLS IN CHAT, ONLY NUMBERS):\n- Booking Advance Required: ${t.requiresBookingAdvance ? `YES (Amount: ${t.bookingAdvanceAmount})` : 'NO'}\n- Order Advance Required: ${t.requiresOrderAdvance ? `YES (Amount: ${t.orderAdvanceAmount})` : 'NO'}\n${t.paymentInstructions ? `- Payment Instructions: ${t.paymentInstructions}` : ''}\n`;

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

        // 📸 Detect If Payment or Confirmation Was Likely Sent (Transaction Lock)
        const isPaymentClaim = userMessage.toLowerCase().match(/(i paid|payment done|paid done|screenshot attached|sent advance)/i);
        const isConfirmation = userMessage.toLowerCase().match(/^(ok|yes|confirm|i like|order now|done|sure|fine)$/i) || (userMessage.length < 5 && userMessage.toLowerCase().includes('ok'));
        
        const paymentContext = isPaymentClaim 
          ? `\n🚨 TRANSACTION STATUS: The user just claimed they PAID. \nYOU MUST NOW CONFIRM RECEIPT and produce the [CREATE_ORDER] tag with notes="Advance Paid".`
          : isConfirmation 
            ? `\n🚨 CONFIRMATION STATUS: The user just said "${userMessage}". \nThis is an ORDER CONFIRMATION. YOU MUST TRIGGER the [CREATE_ORDER] tag immediately.`
            : "";

        const result = await this.testPersona(tenantId, {
            name: settings.name || 'AI Assistant',
            tone: settings.tone || 'Helpful',
            basePrompt: (settings as any).prompt || settings.basePrompt || 'You are a helpful assistant.',
            useAppointments: settings.useAppointments,
            activeCampaignId: currentCampaignId,
            customerName: c.name,
            customerAddress: c.address,
            customerPhone: c.phoneNumber,
            contactId: c.id
        }, `${userMessage}${contactInfo}${paymentContext}`, messages);

        if (result.reply && !result.error) {
            // 📝 RAW FORENSIC LOG
            try { require('fs').appendFileSync('d:/BST/Agently/tmp/ai-debug.log', `[${new Date().toISOString()}] RAW REPLY: "${result.reply}"\n`); } catch(e) {}
            console.log(`[AIService] 🤖 AI Response: "${result.reply.substring(0, 100)}..."`);

            // 1. 🎨 DETECT INTERACTIVE UI TAG FIRST
            const tagMatch = result.reply.match(/\[SEND_INTERACTIVE:((?:[^\]]|\[[^\]]*\])*)\]/i);
            let interactive: any = null;

            if (tagMatch) {
                const tagContent = tagMatch[1];
                const extractParam = (content: string, key: string) => {
                    const regex = new RegExp(`${key}=(['"])(.*?)\\1`, 'i'); // handles " or '
                    const match = content.match(regex);
                    if (match) return match[2];
                    
                    // Fallback for non-quoted or differently structured params like items=[...]
                    const regexNoQuote = new RegExp(`${key}=([\[\{].*?[\}\]])`, 'i');
                    const matchNoQuote = content.match(regexNoQuote);
                    return matchNoQuote ? matchNoQuote[1] : null;
                };

                const type = extractParam(tagContent, 'type');
                const text = extractParam(tagContent, 'text');
                const itemsStr = extractParam(tagContent, 'items');
                const buttonsStr = extractParam(tagContent, 'buttons');

                try {
                    if (type === 'product_card' && itemsStr) {
                        const items = JSON.parse(itemsStr.replace(/'/g, '"'));
                        interactive = {
                            type: 'PRODUCT_CARD',
                            text: text || "Available products",
                            items: items.slice(0, 3)
                        };
                    } else if (buttonsStr) {
                        const buttonsArr = JSON.parse(buttonsStr.replace(/'/g, '"'));
                        const uniqueButtons = [...new Set(buttonsArr)]
                            .filter(b => typeof b === 'string' && b.trim() !== '')
                            .slice(0, 3);

                        if (uniqueButtons.length > 0) {
                            interactive = {
                                type: type?.toLowerCase() === 'button' ? 'INTERACTIVE_BUTTON' : 'INTERACTIVE_LIST',
                                text: text || "Select an option",
                                buttons: uniqueButtons.map((b: any, i: number) => ({ id: `ai_btn_${i}`, title: b.substring(0, 20) }))
                            };
                        }
                    }
                } catch (e: any) { 
                    console.error('[AIService] UI Parse Fail:', e);
                    // Forensic fallback if JSON fails
                    try { require('fs').appendFileSync('d:/BST/Agently/tmp/ai-debug.log', `[ERROR] JSON Parse Fail: ${e.message || e} for content: ${tagContent}\n`); } catch(fsE) {}
                }
            }
            // 2. 📛 DETECT NAME/ADDRESS EXTRACTION TAGS (Unified Atomic Sync)
            const getName = result.reply.match(/\[SET_NAME:\s*"?([^\]"]+?)"?\]/i);
            const getAddr = result.reply.match(/\[SET_ADDRESS:\s*"?([^\]"]+?)"?\]/i);

            if (getName || getAddr) {
                const updateData: any = {};
                if (getName) updateData.name = getName[1].trim();
                if (getAddr) updateData.address = getAddr[1].trim();

                console.log(`[AIService] 📛 Identity Sync:`, updateData);
                await prisma.contact.update({
                    where: { id: conversation.contactId },
                    data: updateData
                });
            }

            // 3. 📅 DETECT AUTONOMOUS BOOKING TAG
            const bookingTagMatch = result.reply.match(/\[BOOK_APPOINTMENT:((?:[^\]]|\[[^\]]*\])*)\]/i);
            
            // 4. 🧹 CLEAN ALL TAGS FOR THE USER VIEW (Aggressive, handles malformed tags)
            const finalCleanedReply = result.reply
                .replace(/\[SET_NAME[\s\S]*?\]/gi, "")
                .replace(/\[SET_ADDRESS[\s\S]*?\]/gi, "")
                .replace(/\[BOOK_APPOINTMENT:(?:[^\]]|\[[^\]]*\])*\]/gi, "") 
                .replace(/\[CREATE_ORDER:(?:[^\]]|\[[^\]]*\])*\]/gi, "")
                .replace(/\[SEND_INTERACTIVE:(?:[^\]]|\[[^\]]*\])*\]/gi, "")
                .trim();

            if (bookingTagMatch) {
                const tagContent = bookingTagMatch[1];
                const extractParam = (content: string, key: string) => {
                    const regex = new RegExp(`${key}=(['"])(.*?)\\1`, 'i');
                    const match = content.match(regex);
                    return match ? match[2] : null;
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

                    // 🧠 Omni-Brain Integration (Senior Approach):
                    // If Workly is connected, also push the booking there.
                    await omniAppService.triggerAction(tenantId, 'CREATE_APPOINTMENT', { 
                        contactId: conversation.contactId, 
                        date, 
                        time, 
                        interest: interest || "General Inquiry" 
                    });
                }
            }

            // 🛍️ NEW: OMNI-BRAIN ORDER DETECTION TAG
            const orderTagMatch = result.reply.match(/\[CREATE_ORDER:((?:[^\]]|\[[^\]]*\])*)\]/i);
            if (orderTagMatch) {
                const tagContent = orderTagMatch[1];
                const extractParam = (content: string, key: string) => {
                    const regex = new RegExp(`${key}=(['"])(.*?)\\1`, 'i');
                    const match = content.match(regex);
                    return match ? match[2] : null;
                };

                const items = extractParam(tagContent, 'items');
                const total = extractParam(tagContent, 'total');
                const address = extractParam(tagContent, 'address');
                const notes = extractParam(tagContent, 'notes');

                if (items) {
                    console.log(`[AIService] 🛒 Order Intent Detected: ${items}`);
                    
                    // 1. Persist Locally FIRST (Safety)
                    const localOrder = await prisma.order.create({
                        data: {
                            tenantId,
                            contactId: conversation.contactId,
                            totalAmount: parseFloat(total || "0"),
                            status: 'CONFIRMED_VIA_AI',
                            items: {
                                create: [{ productName: items.substring(0, 100), quantity: 1, price: parseFloat(total || "0") }]
                            }
                        }
                    });

                    // 2. Trigger Omni External Sync
                    await omniAppService.triggerAction(tenantId, 'CREATE_ORDER', { 
                        contactId: conversation.contactId, 
                        items,
                        total,
                        address: address || conversation.contact.address || "Not Provided",
                        notes: notes || "AI Order confirmed",
                        localOrderId: localOrder.id
                    });
                }
            }

            if (interactive) return { reply: finalCleanedReply, interactive };

            // 🛡️ Final Leak Prevention: NEVER return raw tags.
            // If the reply is empty after cleaning, it means the bot ONLY output a tag.
            // In such cases, we return a fallback human-like confirmation.
            if (!finalCleanedReply.trim() && (bookingTagMatch || orderTagMatch)) {
                return "Got it! I've taken care of that for you. 👍";
            }

            return finalCleanedReply || null;
        } else {
            return null;
        }
    } catch (e: any) {
        console.error(`[AIService] !!! CRASH in handleAutoReply:`, e);
        return "Thinking... 🤖 I'm here. Let's continue with your order.";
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
