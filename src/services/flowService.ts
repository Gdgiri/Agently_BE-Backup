
import { flowRepository } from '../repositories/flowRepository';

export class FlowService {
    async getAll(tenantId: string, channel?: string) {
        return flowRepository.findAll(tenantId, channel);
    }

    async getById(id: string, tenantId: string) {
        return flowRepository.findById(id, tenantId);
    }

    async create(data: { name: string; triggerType: string; tenantId: string; channel?: string; nodes: any[]; edges: any[] }) {
        return flowRepository.create(data);
    }

    async update(id: string, tenantId: string, data: any) {
        return flowRepository.update(id, tenantId, data);
    }

    async delete(id: string, tenantId: string) {
        return flowRepository.delete(id, tenantId);
    }

    async toggleEnabled(id: string, tenantId: string, isEnabled: boolean) {
        const flow = await flowRepository.findById(id, tenantId);
        if (!flow) throw new Error('Flow not found');

        const prisma = (await import('../config/database')).default;
        return prisma.flow.update({ where: { id }, data: { isEnabled } });
    }

    async testTrigger(tenantId: string, text: string) {
        const { eventBus, SystemEvents } = await import('../events/eventBus');

        const payload = {
            text,
            direction: 'inbound',
            conversationId: 'simulator-conv',
            contactId: 'simulator-contact'
        };

        eventBus.emitSystemEvent(SystemEvents.MESSAGE_RECEIVED, tenantId, payload);
        return { success: true, message: `Simulated message: ${text}` };
    }
}

export const flowService = new FlowService();
