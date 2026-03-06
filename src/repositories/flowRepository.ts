
import prisma from '../config/database';

export class FlowRepository {
    async findAll(tenantId: string, channel?: string) {
        return prisma.flow.findMany({
            where: {
                tenantId,
                ...(channel ? { channel } : {})
            },
            include: { nodes: true, edges: true, _count: { select: { executions: true } } },
        });
    }

    async findById(id: string, tenantId: string) {
        return prisma.flow.findFirst({
            where: { id, tenantId },
            include: { nodes: true, edges: true, executions: { take: 10, orderBy: { createdAt: 'desc' } } },
        });
    }

    async create(data: { name: string; triggerType: string; tenantId: string; channel?: string; nodes: any[]; edges: any[] }) {
        const { nodes, edges, ...flowData } = data;
        return prisma.flow.create({
            data: {
                ...flowData,
                channel: flowData.channel || 'WHATSAPP',
                nodes: { createMany: { data: nodes } },
                edges: { createMany: { data: edges } },
            },
            include: { nodes: true, edges: true },
        });
    }

    async update(id: string, tenantId: string, data: any) {
        // Delete old nodes and edges, then recreate
        await prisma.flowNode.deleteMany({ where: { flowId: id } });
        await prisma.flowEdge.deleteMany({ where: { flowId: id } });

        return prisma.flow.update({
            where: { id },
            data: {
                name: data.name,
                triggerType: data.triggerType,
                isEnabled: data.isEnabled,
                channel: data.channel,
                nodes: { createMany: { data: data.nodes } },
                edges: { createMany: { data: data.edges } },
            },
            include: { nodes: true, edges: true },
        });
    }

    async delete(id: string, tenantId: string) {
        return prisma.flow.deleteMany({ where: { id, tenantId } });
    }

    async logExecution(data: { flowId: string; contactId?: string; status: string; currentState?: any; logs?: any }) {
        return prisma.flowExecution.create({ data });
    }
}

export const flowRepository = new FlowRepository();
