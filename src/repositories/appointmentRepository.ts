
import prisma from '../config/database';

export class AppointmentRepository {
    async findAll(tenantId: string) {
        return prisma.appointment.findMany({
            where: { tenantId },
            include: { contact: true, staff: true },
            orderBy: { startTime: 'asc' },
        });
    }

    async findById(id: string, tenantId: string) {
        return prisma.appointment.findFirst({
            where: { id, tenantId },
            include: { contact: true, staff: true },
        });
    }

    async create(data: { contactId: string; tenantId: string; staffId?: string; startTime: Date; endTime: Date; notes?: string }) {
        return prisma.appointment.create({ data, include: { contact: true, staff: true } });
    }

    async update(id: string, data: any) {
        return prisma.appointment.update({ where: { id }, data, include: { contact: true, staff: true } });
    }
}

export const appointmentRepository = new AppointmentRepository();
