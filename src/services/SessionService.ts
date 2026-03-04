import prisma from '../config/database';

export interface FlowSession {
    id: string;
    flowId: string;
    contactId: string;
    currentNodeId: string;
    variables: Record<string, any>;
}

export class SessionService {
    /**
     * Get an active session for a contact and flow.
     */
    static async getActiveSession(contactId: string, tenantId: string, channel: string): Promise<any> {
        return await prisma.flowExecution.findFirst({
            where: {
                contactId,
                status: 'RUNNING',
                channel,
                flow: {
                    tenantId
                }
            } as any,
            include: {
                flow: {
                    include: {
                        nodes: true,
                        edges: true
                    }
                }
            }
        });
    }

    /**
     * Create or update a session.
     */
    static async updateSession(contactId: string, flowId: string, data: { currentNodeId?: string; variables?: Record<string, any>; status?: string }) {
        const active = await prisma.flowExecution.findFirst({
            where: { contactId, flowId, status: 'RUNNING' }
        });

        if (active) {
            const currentState = (active.currentState as any) || {};
            return await prisma.flowExecution.update({
                where: { id: active.id },
                data: {
                    status: data.status || active.status,
                    currentState: {
                        ...currentState,
                        currentNodeId: data.currentNodeId || currentState.currentNodeId,
                        variables: {
                            ...(currentState.variables || {}),
                            ...(data.variables || {})
                        }
                    }
                }
            });
        }

        // Fetch flow to get its channel
        const flow = await prisma.flow.findUnique({ where: { id: flowId }, select: { channel: true } });

        return await prisma.flowExecution.create({
            data: {
                flowId,
                contactId,
                status: 'RUNNING',
                channel: flow?.channel || 'WHATSAPP',
                currentState: {
                    currentNodeId: data.currentNodeId,
                    variables: data.variables || {}
                }
            }
        });
    }

    /**
     * Terminate any active sessions for a contact.
     */
    static async terminateActiveSessions(contactId: string, tenantId: string) {
        return await prisma.flowExecution.updateMany({
            where: {
                contactId,
                status: 'RUNNING',
                flow: {
                    tenantId
                }
            },
            data: { status: 'CANCELLED' }
        });
    }

    /**
     * Mark a session as completed.
     */
    static async completeSession(executionId: string) {
        return await prisma.flowExecution.update({
            where: { id: executionId },
            data: { status: 'COMPLETED' }
        });
    }
}
