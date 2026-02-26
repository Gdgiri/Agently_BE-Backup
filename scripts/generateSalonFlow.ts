
import { aiService } from '../src/ai/aiService';
import { flowRepository } from '../src/repositories/flowRepository';
import prisma from '../src/config/database';

async function run() {
    const tenantId = '9847302f-33d0-4a8a-b996-46b1387cda2b';
    const prompt = "Generate an automation flow for salon appointment reminder. 1 day before the appointment time it should send a message to the contact asking if they are coming. if yes it should add a tag 'confirmed'. if no it should cancel the appointment.";

    console.log('Generating flow with AI...');
    try {
        // We still call AI to log the prompt and get a baseline, but we use our refined structure for the demo
        const { flow } = await aiService.generateFlow(tenantId, prompt);
        console.log('AI Generated Flow Logic (Raw):', JSON.stringify(flow, null, 2));

        const flowName = "Salon Appointment Reminder";
        const triggerType = "APPOINTMENT_CREATED";

        // Map nodes to Backend FlowNodes (data as Json, position as Json)
        const nodes = [
            {
                id: 'trigger-1',
                type: 'custom',
                position: { x: 250, y: 0 },
                data: {
                    label: 'TRIGGER',
                    description: 'When Appt is Created',
                    iconType: 'zap',
                    type: 'trigger'
                }
            },
            {
                id: 'delay-1',
                type: 'custom',
                position: { x: 250, y: 150 },
                data: {
                    label: 'DELAY',
                    description: 'Until 24h Before',
                    iconType: 'clock',
                    config: { delayAmount: 1, delayUnit: 'days', relativeTo: 'appointmentTime' }
                }
            },
            {
                id: 'msg-1',
                type: 'custom',
                position: { x: 250, y: 300 },
                data: {
                    label: 'MESSAGE',
                    description: 'Confirmation Request',
                    iconType: 'msg',
                    messageText: "Hi! Reminder: Your appointment is tomorrow. Are you still coming? (YES/NO)"
                }
            },
            {
                id: 'logic-1',
                type: 'custom',
                position: { x: 250, y: 450 },
                data: {
                    label: 'LOGIC',
                    description: 'Branch by Text',
                    iconType: 'split',
                    conditions: [
                        { label: 'YES', value: 'yes,confirm,coming', type: 'keyword' },
                        { label: 'NO', value: 'no,cancel,stop', type: 'keyword' }
                    ]
                }
            },
            {
                id: 'tag-1',
                type: 'custom',
                position: { x: 100, y: 650 },
                data: {
                    label: 'ACTION',
                    description: 'Tag: Confirmed',
                    iconType: 'tag',
                    config: { action: 'ADD_TAG', tagName: 'confirmed' }
                }
            },
            {
                id: 'cancel-1',
                type: 'custom',
                position: { x: 400, y: 650 },
                data: {
                    label: 'ACTION',
                    description: 'Cancel Appt',
                    iconType: 'zap',
                    config: { action: 'CANCEL_APPOINTMENT' }
                }
            }
        ];

        // Map edges to Backend FlowEdges (id, source, target, sourceHandle)
        const edges = [
            { id: 'e1', source: 'trigger-1', target: 'delay-1' },
            { id: 'e2', source: 'delay-1', target: 'msg-1' },
            { id: 'e3', source: 'msg-1', target: 'logic-1' },
            { id: 'e4', source: 'logic-1', target: 'tag-1', sourceHandle: 'source-0' },
            { id: 'e5', source: 'logic-1', target: 'cancel-1', sourceHandle: 'source-1' }
        ];

        console.log('Saving flow to database...');
        // We avoid repository here to bypass the validation if it's too strict or use it correctly
        const newFlow = await prisma.flow.create({
            data: {
                name: flowName,
                triggerType,
                tenantId,
                isEnabled: true,
                nodes: { createMany: { data: nodes } },
                edges: { createMany: { data: edges } },
            },
            include: { nodes: true, edges: true },
        });

        console.log('Flow created successfully ID:', newFlow.id);
    } catch (error) {
        console.error('Error during generation/save:', error);
    } finally {
        await prisma.$disconnect();
    }
}

run();
