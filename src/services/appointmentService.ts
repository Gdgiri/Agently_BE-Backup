
import { appointmentRepository } from '../repositories/appointmentRepository';
import { eventBus, SystemEvents } from '../events/eventBus';

export class AppointmentService {
    async getAll(tenantId: string) {
        return appointmentRepository.findAll(tenantId);
    }

    async getById(id: string, tenantId: string) {
        return appointmentRepository.findById(id, tenantId);
    }

    async create(data: { contactId: string; tenantId: string; staffId?: string; startTime: string; endTime: string; notes?: string }) {
        const appointment = await appointmentRepository.create({
            ...data,
            startTime: new Date(data.startTime),
            endTime: new Date(data.endTime),
        });

        eventBus.emitSystemEvent(SystemEvents.APPOINTMENT_CREATED, data.tenantId, {
            appointmentId: appointment.id,
            contactId: data.contactId,
        });

        return appointment;
    }

    async update(id: string, tenantId: string, data: any) {
        if (data.startTime) data.startTime = new Date(data.startTime);
        if (data.endTime) data.endTime = new Date(data.endTime);
        return appointmentRepository.update(id, data);
    }
}

export const appointmentService = new AppointmentService();
