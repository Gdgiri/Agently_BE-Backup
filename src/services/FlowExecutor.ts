import prisma from '../config/database';
import { eventBus, SystemEvents } from '../events/eventBus';
import { chatService } from './chatService';

export class FlowExecutor {
    constructor() {
        this.registerHandlers();
        console.log('[FlowExecutor] initialized and listening for events');
    }

    private registerHandlers() {
        console.log('[FlowExecutor] Registering event handlers...');
        eventBus.on(SystemEvents.MESSAGE_RECEIVED, (data) => {
            console.log('[FlowExecutor] Received MESSAGE_RECEIVED event');
            this.executeTrigger('INBOUND_MESSAGE', data);
        });
        eventBus.on(SystemEvents.ORDER_CREATED, (data) => this.executeTrigger('ORDER_CREATED', data));
        eventBus.on(SystemEvents.APPOINTMENT_CREATED, (data) => this.executeTrigger('APPOINTMENT_CREATED', data));
        eventBus.on(SystemEvents.TAG_ADDED, (data) => this.executeTrigger('TAG_ADDED', data));
    }

    private async executeTrigger(triggerType: string, data: any) {
        console.log(`[FlowExecutor] 🔍 executeTrigger: ${triggerType}`, JSON.stringify(data));
        const { tenantId, payload } = data;

        // Prevent bot loops: ignore outbound messages
        if (payload.direction?.toLowerCase() === 'outbound') {
            console.log(`[FlowExecutor] 🤖 Ignoring outbound message to prevent loops`);
            return;
        }

        const messageText = payload.text || payload.content || '';

        try {
            const flows = await prisma.flow.findMany({
                where: { tenantId, triggerType, isEnabled: true },
                include: { nodes: true, edges: true }
            });

            console.log(`[FlowExecutor] ⚡ Evaluating ${flows.length} flows for ${triggerType} (Tenant: ${tenantId})`);

            for (const flow of flows) {
                console.log(`[FlowExecutor] 🧐 Checking flow: "${flow.name}" (${flow.id})`);

                // Find trigger node and check keyword/activation conditions
                const triggerNode = flow.nodes.find((n: any) => n.data.type === 'trigger');

                if (!triggerNode) {
                    console.warn(`[FlowExecutor] ⚠️ Flow "${flow.name}" has no trigger node`);
                    continue;
                }

                if (triggerType === 'INBOUND_MESSAGE') {
                    const data = triggerNode.data as any;
                    const config = data.config || data;
                    const keyword = config.keyword || config.targetKeyword;

                    console.log(`[FlowExecutor]   - Required Keyword: ${keyword || 'MISSING'}, Input: "${messageText}"`);

                    if (!keyword || !messageText.toLowerCase().includes(keyword.toLowerCase())) {
                        console.log(`[FlowExecutor]   ❌ Mismatch or missing keyword for flow "${flow.name}"`);
                        continue;
                    }
                }

                console.log(`[FlowExecutor]   ✅ Match! Triggering flow "${flow.name}"`);
                this.runFlow(flow, payload).catch(err => {
                    console.error(`[FlowExecutor] 💥 Error running flow ${flow.id}:`, err);
                });
            }
        } catch (error) {
            console.error('[FlowExecutor] ❌ Trigger execution failed:', error);
        }
    }

    private async runFlow(flow: any, initialPayload: any) {
        console.log(`[FlowExecutor] 🟢 Starting execution: ${flow.name}`);

        const triggerNode = flow.nodes.find((n: any) => n.data.type === 'trigger');
        if (!triggerNode) {
            console.warn(`[FlowExecutor] No trigger node found for flow ${flow.id}`);
            return;
        }

        // Find the node connected directly to the trigger
        const nextNodeId = this.findNextNode(triggerNode.id, flow);
        if (!nextNodeId) {
            console.warn(`[FlowExecutor] Flow ${flow.id} has no nodes connected to trigger`);
            return;
        }

        const firstActionNode = flow.nodes.find((n: any) => n.id === nextNodeId);
        if (firstActionNode) {
            await this.executeNode(firstActionNode, flow, initialPayload);
        }
    }

    private async interpolate(text: string, contactId: string, tenantId: string): Promise<string> {
        if (!text) return '';

        try {
            const prisma = (await import('../config/database')).default;
            const contact = await prisma.contact.findFirst({
                where: { id: contactId, tenantId },
                include: { tenant: true }
            }) as any;

            if (!contact) return text;

            const nameParts = (contact.name || 'Friend').split(' ');
            const firstName = nameParts[0];
            const lastName = nameParts.length > 1 ? nameParts[nameParts.length - 1] : '';

            const variables: Record<string, string> = {
                '{first_name}': firstName,
                '{last_name}': lastName,
                '{full_name}': contact.name || 'Friend',
                '{phone_number}': contact.phoneNumber,
                '{email}': contact.email || '',
                '{country}': contact.tenant?.country || 'US',
                '{language_code}': 'en',
                '{website}': ''
            };

            let interpolated = text;
            for (const [key, value] of Object.entries(variables)) {
                interpolated = interpolated.replace(new RegExp(key, 'g'), value);
            }
            return interpolated;
        } catch (e) {
            console.error('[FlowExecutor] Interpolation error:', e);
            return text;
        }
    }

    private async executeNode(node: any, flow: any, payload: any) {
        const semanticType = node.data.type || node.data.label?.toLowerCase() || 'unknown';
        const contactId: string = payload.contactId;
        const tenantId: string = flow.tenantId;

        console.log(`[FlowExecutor] ⏩ Node ${node.id} [${semanticType}]`);

        try {
            switch (semanticType) {
                case 'message':
                case 'msg':
                    const rawText = node.data.messageText || node.data.text || node.data.description;
                    const content = await this.interpolate(rawText, contactId, tenantId);

                    if (content && payload.conversationId) {
                        const messageType = node.data.messageType || 'TEXT';
                        const options: any = {
                            mediaUrl: node.data.mediaUrl,
                            buttons: node.data.buttons, // [{ id: '1', title: 'Yes' }]
                            header: await this.interpolate(node.data.header, contactId, tenantId),
                            footer: await this.interpolate(node.data.footer, contactId, tenantId),
                            sections: node.data.sections,
                            buttonName: node.data.buttonName
                        };

                        console.log(`[FlowExecutor] ✉️ Sending ${messageType} message via ChatService`);
                        await chatService.sendMessage(payload.conversationId, content, messageType, tenantId, options);
                    }
                    break;

                case 'logic':
                case 'split':
                case 'choice':
                    const messageText = (payload.text || payload.content || '').toLowerCase().trim();
                    const conditions = node.data.conditions || [];

                    let matchedHandle = null;
                    for (let i = 0; i < conditions.length; i++) {
                        const cond = conditions[i];
                        const keywords = (cond.value || '').toLowerCase().split(',').map((k: string) => k.trim());

                        if (keywords.some((k: string) => messageText.includes(k))) {
                            matchedHandle = `source-${i}`;
                            console.log(`[FlowExecutor] 🎯 Logical match: "${matchedHandle}" for input "${messageText}"`);
                            break;
                        }
                    }

                    if (matchedHandle) {
                        const targetId = this.findNextNode(node.id, flow, matchedHandle);
                        if (targetId) {
                            const nextNode = flow.nodes.find((n: any) => n.id === targetId);
                            await this.executeNode(nextNode, flow, payload);
                        }
                        return; // Choice logic defines the path, don't follow default edge
                    }
                    break;

                case 'delay':
                case 'clock':
                    const seconds = node.data.delaySeconds || node.data.config?.delayAmount || 1;
                    console.log(`[FlowExecutor] ⏳ Delaying for ${seconds}s...`);
                    await new Promise(resolve => setTimeout(resolve, seconds * 1000));
                    break;

                case 'action':
                case 'tag':
                    console.log(`[FlowExecutor] 🛠️ Executing action: ${node.data.config?.action || node.data.description || 'unspecified'}`);
                    const actionName = node.data.config?.action || node.data.description;

                    if (contactId && actionName) {
                        try {
                            const { contactService, tagService } = await import('./contactService');

                            // Find or create the tag
                            let tag = await tagService.getAll(flow.tenantId).then(tags => tags.find(t => t.name.toLowerCase() === actionName.toLowerCase()));
                            if (!tag) {
                                tag = await tagService.create({ name: actionName, tenantId: flow.tenantId });
                            }

                            await contactService.addTag(contactId, tag.id, flow.tenantId);
                            console.log(`[FlowExecutor] ✅ Tag "${actionName}" added to contact ${contactId}`);
                        } catch (err) {
                            console.error('[FlowExecutor] Failed to add tag in flow:', err);
                        }
                    }
                    break;

                case 'flow':
                    console.log(`[FlowExecutor] 🌊 Sending WhatsApp Flow: ${node.data.flowId}`);
                    if (payload.conversationId) {
                        const prisma = (await import('../config/database')).default;
                        const tenantData = await prisma.tenant.findUnique({
                            where: { id: flow.tenantId },
                            select: { phoneNumberId: true, accessToken: true }
                        });

                        if (tenantData?.phoneNumberId && tenantData?.accessToken) {
                            const { MetaService } = await import('../integrations/MetaService');
                            const meta = new MetaService(tenantData.accessToken, tenantData.phoneNumberId);

                            const conv = await prisma.conversation.findUnique({
                                where: { id: payload.conversationId },
                                include: { contact: true }
                            });

                            let initialData = {};
                            try {
                                if (typeof node.data.initialData === 'string') {
                                    initialData = JSON.parse(node.data.initialData);
                                } else if (typeof node.data.initialData === 'object') {
                                    initialData = node.data.initialData || {};
                                }
                            } catch (e) {
                                console.warn('[FlowExecutor] Failed to parse initialData JSON:', e);
                            }

                            if (conv?.contact?.phoneNumber) {
                                await meta.sendFlow(conv.contact.phoneNumber, {
                                    flowId: node.data.flowId,
                                    flowCta: node.data.flowCta || 'Open Flow',
                                    screen: node.data.screen,
                                    data: initialData,
                                    header: node.data.header,
                                    body: node.data.messageText || 'Please click the button below to continue.',
                                    footer: node.data.footer,
                                    mode: node.data.mode || 'published'
                                });
                            }
                        }
                    }
                    break;

                default:
                    console.warn(`[FlowExecutor] ⚠️ Unknown node type: ${semanticType}`);
            }

            // Standard traversal for nodes without internal branching logic (like choice)
            const nextNodeId = this.findNextNode(node.id, flow);
            if (nextNodeId) {
                const nextNode = flow.nodes.find((n: any) => n.id === nextNodeId);
                await this.executeNode(nextNode, flow, payload);
            }
        } catch (err) {
            console.error(`[FlowExecutor] Node execution error [${node.id}]:`, err);
        }
    }

    private findNextNode(sourceId: string, flow: any, handle?: string): string | null {
        const edge = flow.edges.find((e: any) =>
            e.source === sourceId && (handle ? e.sourceHandle === handle : true)
        );
        return edge ? edge.target : null;
    }
}

export const flowExecutor = new FlowExecutor();
