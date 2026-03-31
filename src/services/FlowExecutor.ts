import prisma from '../config/database';
import { eventBus, SystemEvents } from '../events/eventBus';
import { chatService } from './chatService';
import { SessionService } from './SessionService';
import { aiService } from '../ai/aiService';
import { shopFlowService } from './shopFlowService';

export class FlowExecutor {
    constructor() {
        this.registerHandlers();
    }

    private registerHandlers() {
        eventBus.on(SystemEvents.MESSAGE_RECEIVED, async (data) => {
            await this.handleInbound(data);
        });
        eventBus.on(SystemEvents.ORDER_CREATED, (data) => this.executeTrigger('ORDER_CREATED', data));
        eventBus.on(SystemEvents.TAG_ADDED, (data) => this.executeTrigger('TAG_ADDED', data));
    }

    private async handleInbound(data: any) {
        const { tenantId, payload } = data;
        const contactId = payload.contactId;
        const channel = (payload.channel || 'WHATSAPP').toUpperCase();
        console.log(`[FlowExecutor] 🔍 Handling inbound: channel=${channel}, contactId=${contactId}, isOutbound=${payload.direction?.toLowerCase() === 'outbound'}, text="${payload.text || payload.content}"`);

        if (payload.direction?.toLowerCase() === 'outbound') return;

        const isInteractive = !!(payload.buttonId || payload.listId);
        const isAIButton = payload.buttonId?.startsWith('ai_btn_');
        let triggered = false;

        // 🧠 AI PRIORITY OVERRIDE:
        if (isAIButton) {
            console.log(`[FlowExecutor] 🤖 AI Button detected (${payload.buttonId}). Terminating existing sessions for AI take-over.`);
            await SessionService.terminateActiveSessions(contactId, tenantId);
        }

        // 🛍️ SHOP FLOW PRIORITY: Handle shop interaction buttons/list selections before everything else
        const interactiveId = payload.buttonId || payload.listId;
        if (interactiveId?.startsWith('shop_')) {
            console.log(`[FlowExecutor] 🛒 Shop interaction detected: ${interactiveId}`);
            const handled = await shopFlowService.routeInteraction(
                tenantId,
                payload.conversationId,
                contactId,
                interactiveId
            );
            if (handled) return;
        }

        // 1. Check for active session FIRST
        const activeSession = await SessionService.getActiveSession(contactId, tenantId, channel);

        if (activeSession) {
            console.log(`[FlowExecutor] 🔄 Resuming session for contact ${contactId} at node ${activeSession.currentState.currentNodeId}`);
            const resumed = await this.resumeFlow(activeSession, payload);
            
            if (resumed) {
                return; // Exit - session handled it
            }

            // 🛡️ RE-PROMPT GUARD (Flow Crossing Fix): 
            // If in an enquiry/important flow, we re-prompt the current node rather than falling back to AI.
            const flowName = (activeSession.flow?.name || '').toLowerCase();
            if (flowName.includes('enquiry') || flowName.includes('lead') || flowName.includes('vanmegam')) {
                console.log(`[FlowExecutor] 🛡️ Flow Priority Guard: Re-prompting user for flow "${activeSession.flow.name}"`);
                const currentNode = activeSession.flow.nodes.find((n: any) => n.id === activeSession.currentState.currentNodeId);
                if (currentNode) {
                    // We can re-execute the same node to prompt again.
                    await this.executeNode(currentNode, activeSession.flow, payload, activeSession.currentState.variables);
                    return; // Mutes all trigger fallbacks and AI Auto-replies!
                }
            }

            console.log(`[FlowExecutor] ⚠️ Session failed to handle input. Continuing to triggers.`);
        }

        // 2. If no active session, check for triggers
        // For Plain Text messages: Check for Keyword Triggers
        if (!isInteractive) {
            triggered = await this.executeTrigger('INBOUND_MESSAGE', data);
        }

        // 3. Special case: Interactive message but no session
        if (!triggered && isInteractive) {
            triggered = await this.executeTrigger('INBOUND_MESSAGE', data);
        }

        // 4. Fallback to AI Auto-Reply if enabled
        if (!triggered && (!isInteractive || isAIButton)) {
            const messageText = payload.text || payload.content || '';
            const greetingRegex = /^(hi|hello|hey|hii|helo|howdy|good (morning|afternoon|evening)|start|menu|help|ola|salut|namaste|hai|sup|yo)$/i;

            // 🛍️ SHOP GREETING INTERCEPT: If user says hi/hello and no session active, start shop flow
            if (greetingRegex.test(messageText.trim()) && !shopFlowService.hasActiveSession(tenantId, contactId)) {
                console.log(`[FlowExecutor] 🛍️ Greeting detected — starting shop discovery flow for contact ${contactId}`);
                const shopHandled = await shopFlowService.handleGreeting(tenantId, payload.conversationId, contactId);
                if (shopHandled) return; // Products configured — shop flow took over
            }

            // 🛍️ SHOP TEXT INPUT: Handle user typing while in shop session
            if (shopFlowService.hasActiveSession(tenantId, contactId)) {
                const typedText = messageText.trim();

                // 1. Check for numeric selection (1, 2, 3...)
                if (/^\d+$/.test(typedText)) {
                    console.log(`[FlowExecutor] 🔢 Numeric input detected in shop session: ${typedText}`);
                    const handledNum = await shopFlowService.handleNumericInput(tenantId, payload.conversationId, contactId, typedText);
                    if (handledNum) return;
                }

                // 2. Check for manual type selection (text matching)
                const session = shopFlowService.getSession(tenantId, contactId);
                if (session?.step === 'TYPE') {
                    const shopHandled = await shopFlowService.handleTypeSelection(tenantId, payload.conversationId, contactId, typedText);
                    if (shopHandled) return;
                }
            }

            // Emit typing status before AI processing
            eventBus.emit(SystemEvents.TYPING_STATUS, {
                tenantId,
                payload: { conversationId: payload.conversationId, isTyping: true }
            });

            try {
                const response: any = await aiService.handleAutoReply(tenantId, payload.conversationId, messageText);
                if (response) {
                    if (typeof response === 'string') {
                        await chatService.sendMessage(payload.conversationId, response, 'TEXT', tenantId);
                    } else if (response.interactive) {
                        // Handle Agentic UI (Interactive AI response)
                        await chatService.sendMessage(payload.conversationId, response.interactive.text || response.reply, response.interactive.type, tenantId, {
                            buttons: response.interactive.buttons,
                            sections: response.interactive.sections
                        });
                    }
                }
            } catch (error) {
                console.error('[FlowExecutor] AI Auto-Reply error:', error);
            } finally {
                // Always stop typing indicator
                eventBus.emit(SystemEvents.TYPING_STATUS, {
                    tenantId,
                    payload: { conversationId: payload.conversationId, isTyping: false }
                });
            }
        }
    }

    private async executeTrigger(triggerType: string, data: any): Promise<boolean> {
        const { tenantId, payload } = data;
        const messageText = payload.text || payload.content || '';
        const incomingText = messageText.toLowerCase().trim();

        // 💡 WAKE WORD BYPASS: If they say "Agently" or call the bot, skip flows and go to AI
        if (incomingText.includes('agently') || incomingText.includes('hey bot')) {
            console.log(`[FlowExecutor] 🗣️ Wake word detected. Skipping flows for AI Auto-Reply.`);
            return false; // return false so it falls back to handleAutoReply
        }

        try {
            const channel = (payload.channel || 'WHATSAPP').toUpperCase();
            const flows = await prisma.flow.findMany({
                where: {
                    tenantId,
                    triggerType,
                    isEnabled: true,
                    channel: channel
                },
                include: { nodes: true, edges: true }
            });

            console.log(`[FlowExecutor] 📂 Found ${flows.length} enabled flows for channel ${channel} and trigger ${triggerType}`);

            let triggered = false;
            for (const flow of flows) {
                const triggerNode = (flow as any).nodes.find((n: any) => n.data.type === 'trigger');
                if (!triggerNode) continue;

                if (triggerType === 'INBOUND_MESSAGE') {
                    const config = triggerNode.data as any;
                    const keywordStr = (config.keyword || config.targetKeyword || '').trim().toLowerCase();
                    if (!keywordStr) continue;

                    const keywords = keywordStr.split(',').map((k: string) => k.trim()).filter((k: string) => k !== '');
                    const triggerMode = config.triggerMode === 'exact' ? 'exact' : (config.triggerMode === 'contains' ? 'contains' : 'exact'); // Default to exact for 'keyword'
                    const incomingText = messageText.toLowerCase().trim();

                    console.log(`[FlowExecutor] 🔍 Checking Flow: "${flow.name}" | Trigger: "${keywordStr}" | Mode: ${triggerMode} | Target: "${incomingText}"`);

                    let isMatched = keywords.some((k: string) => {
                        if (k === 'all') return true;
                        if (triggerMode === 'exact') return incomingText === k;
                        if (triggerMode === 'contains') return incomingText.includes(k);
                        return false;
                    });

                    // 💡 TYPO HANDLING: If no direct match, try fuzzy matching (Levenshtein)
                    if (!isMatched && triggerMode === 'exact') {
                        isMatched = keywords.some((k: string) => {
                            if (k.length < 3) return false; // Don't fuzzy match very short words
                            const distance = this.calculateLevenshtein(incomingText, k);
                            // Threshold: Allow 1 typo for words 4-6 chars, 2 typos for 7+ chars
                            const threshold = k.length <= 6 ? 1 : 2;
                            if (distance <= threshold) {
                                console.log(`[FlowExecutor] 🪄 Fuzzy Match: "${incomingText}" matches "${k}" (Distance: ${distance})`);
                                return true;
                            }
                            return false;
                        });
                    }

                    if (!isMatched) {
                        console.log(`[FlowExecutor] ❌ No match for flow "${flow.name}"`);
                        continue;
                    }
                }

                // Emit typing status before flow execution
                eventBus.emit(SystemEvents.TYPING_STATUS, {
                    tenantId,
                    payload: { conversationId: payload.conversationId, isTyping: true }
                });

                try {
                    // Terminate any existing sessions before starting new flow
                    await SessionService.terminateActiveSessions(payload.contactId, tenantId);
                    await this.runFlow(flow, payload);
                } finally {
                    eventBus.emit(SystemEvents.TYPING_STATUS, {
                        tenantId,
                        payload: { conversationId: payload.conversationId, isTyping: false }
                    });
                }

                triggered = true;
                break; // 💡 Only trigger the first matching flow to prevent conflicts
            }

            // 📢 CAMPAIGN TRIGGER FALLBACK: If no Flow matched, check Campaigns for keywords
            if (!triggered && triggerType === 'INBOUND_MESSAGE') {
                const campaigns = await prisma.campaign.findMany({
                    where: { 
                        tenantId,
                        OR: [
                            { triggerKeywords: { contains: messageText } },
                            { slug: { equals: messageText.toLowerCase().trim() } }
                        ]
                    }
                });

                for (const campaign of campaigns) {
                    const keywords = (campaign.triggerKeywords || '').toLowerCase().split(',').map(k => k.trim());
                    const isMatched = keywords.some(k => k === incomingText) || campaign.slug?.toLowerCase() === incomingText;

                    if (isMatched) {
                        console.log(`[FlowExecutor] 📢 Campaign Trigger: "${incomingText}" matches Campaign "${campaign.name}"`);
                        const { campaignService } = await import('./campaignService');
                        await campaignService.triggerForContact(campaign.id, tenantId, payload.contactId);
                        triggered = true;
                        break;
                    }
                }
            }

            // 💡 AI INTENT FALLBACK (DISABLED): User requested flows to only trigger by exact keyword.
            // Conversational triggers are handled by the AI Auto-Reply (RAG) instead.
            /*
            if (!triggered && triggerType === 'INBOUND_MESSAGE') {
                console.log(`[FlowExecutor] 🧠 No keyword match. Trying AI intent fallback...`);
                const matchedFlowId = await aiService.matchIntentToFlow(tenantId, messageText.toLowerCase().trim(), flows);
                if (matchedFlowId) {
                    console.log(`[FlowExecutor] ✅ AI matched intent to flow ID: ${matchedFlowId}`);
                    await SessionService.terminateActiveSessions(payload.contactId, tenantId);
                    const flow = flows.find(f => f.id === matchedFlowId);
                    if (flow) await this.runFlow(flow, payload);
                    triggered = true;
                }
            }
            */

            return triggered;
        } catch (error) {
            console.error('[FlowExecutor] Trigger execution failed:', error);
            return false;
        }
    }

    private async runFlow(flow: any, initialPayload: any) {
        const triggerNode = flow.nodes.find((n: any) => n.data.type === 'trigger');
        if (!triggerNode) return;

        const nextNodeId = this.findNextNode(triggerNode.id, flow);
        if (nextNodeId) {
            const firstNode = flow.nodes.find((n: any) => n.id === nextNodeId);
            await this.executeNode(firstNode, flow, initialPayload, {});
        }
    }

    private async resumeFlow(session: any, payload: any): Promise<boolean> {
        const flow = session.flow;
        // The current node in the session is the node we WERE waiting at.
        // For an input node, we now have the reply.
        const currentNode = flow.nodes.find((n: any) => n.id === session.currentState.currentNodeId);
        if (!currentNode) {
            await SessionService.completeSession(session.id);
            return false;
        }

        const variables = session.currentState.variables || {};
        const nodeType = currentNode.data.type || '';

        // Handle interaction response
        if (nodeType.startsWith('interaction_input')) {
            const varName = currentNode.data.variable || 'last_input';
            variables[varName] = payload.text || payload.content;
            console.log(`[FlowExecutor] 💾 Saved variable: ${varName} = ${variables[varName]}`);
        }

        // Logic nodes might also resume if they were waiting for a keyword but didn't match immediately
        // but usually they execute instantly on the message that triggered them.

        // Find next node from the interaction node based on user response
        const handle = await this.getHandleForPayload(currentNode, payload);
        console.log(`[FlowExecutor] 🧩 Handle resolved: ${handle || 'NONE'}`);

        const nextNodeId = this.findNextNode(currentNode.id, flow, handle);
        console.log(`[FlowExecutor] 🔜 Next Node resolved: ${nextNodeId || 'END OF FLOW'}`);

        if (nextNodeId) {
            const nextNode = flow.nodes.find((n: any) => n.id === nextNodeId);
            await this.executeNode(nextNode, flow, payload, variables);
            return true;
        } else if (handle) {
            // If they clicked a button but it didn't lead anywhere, complete session and return true (handled)
            await SessionService.completeSession(session.id);
            console.log(`[FlowExecutor] 🏁 Flow completed (no path for handle ${handle}) for contact ${payload.contactId}`);
            return true;
        } else {
            // If they typed something that didn't match a button, return false so triggers can check it
            console.log(`[FlowExecutor] ❓ No matching handle for input "${payload.text || payload.content}". Falling back to triggers.`);
            return false;
        }
    }

    private async getHandleForPayload(node: any, payload: any): Promise<string | undefined> {
        const text = (payload.text || payload.content || '').toLowerCase().trim();
        const buttonId = payload.buttonId; // 💡 FIX: ONLY use buttonId, never message.id
        const type = node.data.type;
        const interactionType = node.data.interactionType || type.replace('interaction_', '');

        console.log(`[FlowExecutor] 🔍 Finding handle for interaction: ${interactionType}, buttonId: ${buttonId}, text: ${text}`);

        if (interactionType === 'BUTTONS' || interactionType === 'BUTTON' || interactionType === 'interaction_buttons' || type === 'bot_interactive') {
            const buttons = node.data.buttons || [];

            // 1. Try to match by Button ID (Payload)
            if (buttonId) {
                const matchIndex = buttons.findIndex((b: any) => b.id === buttonId);
                if (matchIndex !== -1) {
                    const id = buttons[matchIndex].id || matchIndex.toString();
                    return `button-${id}`;
                }
            }

            // 2. Try to match by Text (Fallback)
            const matchIndex = buttons.findIndex((b: any) =>
                b.title?.toLowerCase() === text || b.label?.toLowerCase() === text || b.id?.toLowerCase() === text
            );
            if (matchIndex !== -1) {
                const id = buttons[matchIndex].id || matchIndex.toString();
                return `button-${id}`;
            }

            // 3. Try to match by Number (Instagram / Text Fallback)
            if (/^\d+$/.test(text)) {
                const index = parseInt(text) - 1;
                if (index >= 0 && index < buttons.length) {
                    const id = buttons[index].id || index.toString();
                    console.log(`[FlowExecutor] 🔢 Numeric match: ${text} -> Button Index ${index} (ID: ${id})`);
                    return `button-${id}`;
                }
            }
        } else if (interactionType === 'LIST' || interactionType === 'interaction_list') {
            // 1. Try to match by row index if input is a number
            if (/^\d+$/.test(text)) {
                const targetIndex = parseInt(text);
                let currentCount = 1;
                const sections = node.data.sections || [];
                for (const section of sections) {
                    for (const row of (section.rows || [])) {
                        if (currentCount === targetIndex) {
                            console.log(`[FlowExecutor] 🔢 Numeric list match: ${text} -> Row "${row.title}"`);
                            return 'list-menu'; // Lists usually have a single 'list-menu' output
                        }
                        currentCount++;
                    }
                }
            }
            return 'list-menu';
        }

        return undefined;
    }

    private async interpolate(text: string, contactId: string, tenantId: string, sessionVars: any): Promise<string> {
        if (!text) return '';
        let interpolated = text;

        // Session Variables: {{var_name}}
        for (const [key, value] of Object.entries(sessionVars)) {
            interpolated = interpolated.replace(new RegExp(`{{${key}}}`, 'g'), String(value));
        }

        // System Variables: {first_name}, etc.
        try {
            const contact = await prisma.contact.findFirst({
                where: { id: contactId, tenantId },
                include: { tenant: true }
            });
            if (contact) {
                const nameParts = (contact.name || 'Friend').split(' ');
                const sysVars: Record<string, string> = {
                    '{first_name}': nameParts[0],
                    '{full_name}': contact.name || 'Friend',
                    '{phone_number}': contact.phoneNumber || ''
                };
                for (const [key, value] of Object.entries(sysVars)) {
                    interpolated = interpolated.replace(new RegExp(key, 'g'), value);
                }
            }
        } catch (e) { }

        return interpolated;
    }

    private async executeNode(node: any, flow: any, payload: any, variables: any) {
        const type = node.data.type || '';
        const contactId: string = payload.contactId;
        const tenantId: string = flow.tenantId;

        console.log(`[FlowExecutor] ⏩ Executing Node: ${node.id} (${type})`);

        try {
            // 1. ACTION NODES (Instant)
            if (type === 'action' || type.startsWith('action_') || type === 'bot_simple' || type === 'bot_media' || type === 'bot_template') {
                await this.handleActionNode(node, flow, payload, variables);
                // Continue execution
                const nextId = this.findNextNode(node.id, flow);
                if (nextId) {
                    const nextNode = flow.nodes.find((n: any) => n.id === nextId);
                    await this.executeNode(nextNode, flow, payload, variables);
                }
            }
            // 2. INTERACTION NODES (Pause)
            else if (type === 'interaction' || type.startsWith('interaction_') || type === 'bot_interactive') {
                await this.handleInteractionNode(node, flow, payload, variables);
                // PAUSE execution by returning. Flow will resume on next message.
            }
            // 3. FLOW CONTROL NODES
            else if (type === 'flow' || type.startsWith('flow_')) {
                await this.handleFlowControlNode(node, flow, payload, variables);
            }
            // FALLBACK for legacy nodes
            else {
                await this.handleLegacyNode(node, flow, payload, variables);
            }
        } catch (err) {
            console.error(`[FlowExecutor] Node execution error [${node.id}]:`, err);
        }
    }

    private async handleActionNode(node: any, flow: any, payload: any, variables: any) {
        const type = node.data.type;
        const actionType = node.data.actionType || type.replace('action_', '');
        const content = await this.interpolate(node.data.messageText || node.data.text, payload.contactId, flow.tenantId, variables);

        console.log(`[FlowExecutor] 🎬 Handling Action: ${actionType}`);

        switch (actionType) {
            case 'text':
            case 'action_text':
            case 'bot_simple':
                await chatService.sendMessage(payload.conversationId, content, 'TEXT', flow.tenantId);
                break;
            case 'media':
            case 'image':
            case 'action_image':
            case 'bot_media':
                const mediaType = node.data.headerType || 'IMAGE';
                await chatService.sendMessage(payload.conversationId, content, mediaType, flow.tenantId, {
                    mediaUrl: node.data.mediaUrl,
                    caption: await this.interpolate(node.data.caption || '', payload.contactId, flow.tenantId, variables)
                });
                break;
            case 'webhook':
            case 'action_webhook':
                console.log(`[FlowExecutor] 🌐 Calling Webhook: ${node.data.url}`);
                // Implement fetch call here
                break;
            case 'template':
            case 'action_template':
            case 'bot_template':
                console.log(`[FlowExecutor] 📋 Raw Template Node Data:`, JSON.stringify(node.data));
                const templateParams = node.data.templateParams || {};
                const bodyParams = [];

                // Sort parameters numerically to match Meta's {{1}}, {{2}} order
                const paramKeys = Object.keys(templateParams)
                    .map(Number)
                    .filter(n => !isNaN(n))
                    .sort((a, b) => a - b);

                for (const key of paramKeys) {
                    const rawValue = templateParams[key];
                    const resolvedValue = await this.interpolate(rawValue, payload.contactId, flow.tenantId, variables);
                    bodyParams.push({ type: 'text', text: resolvedValue });
                }

                const components = [];
                if (bodyParams.length > 0) {
                    components.push({
                        type: 'body',
                        parameters: bodyParams
                    });
                }

                console.log(`[FlowExecutor] 🧩 Template Components:`, JSON.stringify(components));

                await chatService.sendMessage(payload.conversationId, content, 'TEMPLATE', flow.tenantId, {
                    templateName: node.data.templateName,
                    languageCode: node.data.languageCode || 'en_US',
                    components: components
                });
                break;
            case 'email':
            case 'action_email':
                const emailSubject = await this.interpolate(node.data.subject || 'Re: Inquiry', payload.contactId, flow.tenantId, variables);
                await chatService.sendMessage(payload.conversationId, content, 'TEXT', flow.tenantId, {
                    subject: emailSubject,
                    channel: 'EMAIL'
                });
                break;
        }
    }

    private async handleInteractionNode(node: any, flow: any, payload: any, variables: any) {
        const type = node.data.type;
        const interactionType = node.data.interactionType || type.replace('interaction_', '');
        const content = await this.interpolate(node.data.messageText || node.data.question || '', payload.contactId, flow.tenantId, variables);

        console.log(`[FlowExecutor] 💬 Handling Interaction: ${interactionType}`);

        if (interactionType === 'BUTTONS' || interactionType === 'interaction_buttons' || type === 'bot_interactive') {
            const buttons = node.data.buttons || [];
            const urlButton = buttons.find((b: any) => b.url);

            if (urlButton) {
                // Meta only supports ONE CTA URL button.
                console.log(`[FlowExecutor] 🔗 URL Button detected, using INTERACTIVE_CTA`);
                await chatService.sendMessage(payload.conversationId, content, 'INTERACTIVE_CTA', flow.tenantId, {
                    buttonLabel: urlButton.title,
                    url: await this.interpolate(urlButton.url, payload.contactId, flow.tenantId, variables),
                    header: node.data.headerText,
                    footer: node.data.footerText,
                    mediaUrl: node.data.mediaUrl,
                    headerType: node.data.headerType
                });
            } else {
                await chatService.sendMessage(payload.conversationId, content, 'INTERACTIVE_BUTTON', flow.tenantId, {
                    buttons: buttons.map((b: any, i: number) => ({ id: b.id || `btn_${i}`, title: b.label || b.title })),
                    header: node.data.headerText,
                    footer: node.data.footerText,
                    mediaUrl: node.data.mediaUrl,
                    headerType: node.data.headerType
                });
            }
        } else if (interactionType === 'CTA') {
            await chatService.sendMessage(payload.conversationId, content, 'INTERACTIVE_CTA', flow.tenantId, {
                buttonLabel: node.data.ctaLabel || 'Visit Website',
                url: await this.interpolate(node.data.ctaUrl || '', payload.contactId, flow.tenantId, variables),
                header: node.data.headerText,
                footer: node.data.footerText,
                mediaUrl: node.data.mediaUrl,
                headerType: node.data.headerType
            });
        } else if (interactionType === 'LIST' || interactionType === 'interaction_list') {
            await chatService.sendMessage(payload.conversationId, content, 'INTERACTIVE_LIST', flow.tenantId, {
                buttonName: node.data.buttonTitle || 'Select Option',
                sections: node.data.sections,
                header: node.data.headerText,
                footer: node.data.footerText,
                mediaUrl: node.data.mediaUrl,
                headerType: node.data.headerType
            });
        } else if (interactionType === 'INPUT' || interactionType === 'interaction_input') {
            await chatService.sendMessage(payload.conversationId, content, 'TEXT', flow.tenantId);
        }

        // Save session state to wait for response
        await SessionService.updateSession(payload.contactId, flow.id, {
            currentNodeId: node.id,
            variables
        });
        console.log(`[FlowExecutor] ⏸️ Paused at node ${node.id}, waiting for response.`);
    }

    private async handleFlowControlNode(node: any, flow: any, payload: any, variables: any) {
        const type = node.data.type;
        if (type === 'flow_delay') {
            const seconds = node.data.delaySeconds || 5;
            await new Promise(resolve => setTimeout(resolve, seconds * 1000));
            const nextId = this.findNextNode(node.id, flow);
            if (nextId) {
                const nextNode = flow.nodes.find((n: any) => n.id === nextId);
                await this.executeNode(nextNode, flow, payload, variables);
            }
        } else if (type === 'flow_end') {
            await SessionService.updateSession(payload.contactId, flow.id, { status: 'COMPLETED' });
        }
    }

    private async handleLegacyNode(node: any, flow: any, payload: any, variables: any) {
        // ... implementation for old nodes if needed to maintain backwards compatibility ...
    }

    private findNextNode(sourceId: string, flow: any, handle?: string): string | null {
        const edge = flow.edges.find((e: any) => {
            if (e.source !== sourceId) return false;

            if (handle) {
                // If a handle is provided (Button ID or List Menu), it MUST match exactly
                return e.sourceHandle === handle;
            } else {
                // If no handle (Action node or typed input), only follow edges with null/empty handles
                return e.sourceHandle === null || e.sourceHandle === undefined || e.sourceHandle === '';
            }
        });
        return edge ? edge.target : null;
    }

    private calculateLevenshtein(s1: string, s2: string): number {
        const len1 = s1.length;
        const len2 = s2.length;
        const matrix: number[][] = [];

        for (let i = 0; i <= len1; i++) {
            matrix[i] = [i];
        }
        for (let j = 0; j <= len2; j++) {
            matrix[0][j] = j;
        }

        for (let i = 1; i <= len1; i++) {
            for (let j = 1; j <= len2; j++) {
                const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
                matrix[i][j] = Math.min(
                    matrix[i - 1][j] + 1,      // deletion
                    matrix[i][j - 1] + 1,      // insertion
                    matrix[i - 1][j - 1] + cost // substitution
                );
            }
        }
        return matrix[len1][len2];
    }
}

export const flowExecutor = new FlowExecutor();
