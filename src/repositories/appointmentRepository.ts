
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

    async create(data: { contactId: string; tenantId: string; staffId?: string | null; serviceInterest?: string | null; campaignId?: string | null; startTime: Date; endTime: Date; notes?: string }) {
        return prisma.appointment.create({ data, include: { contact: true, staff: true } });
    }

    async update(id: string, data: any) {
        return prisma.appointment.update({ where: { id }, data, include: { contact: true, staff: true } });
    }

    async findLatestForContact(contactId: string, tenantId: string) {
        return prisma.appointment.findFirst({
            where: { 
                contactId, 
                tenantId,
                status: { in: ['PENDING', 'SCHEDULED'] },
                startTime: { gte: new Date() } // Only consider future appointments
            },
            orderBy: { startTime: 'desc' }
        });
    }
}

export const appointmentRepository = new AppointmentRepository();
