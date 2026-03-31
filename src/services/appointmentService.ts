
import { appointmentRepository } from '../repositories/appointmentRepository';
import { eventBus, SystemEvents } from '../events/eventBus';
import prisma, { withReconnect } from '../config/database';
import { MetaService } from '../integrations/MetaService';
import { contactService } from './contactService';
import { chatService } from './chatService';
import { chatRepository } from '../repositories/chatRepository';

export class AppointmentService {
    async getAll(tenantId: string) {
        const appointments = await appointmentRepository.findAll(tenantId);
        return this.enrichAppointmentsWithCampaigns(appointments, tenantId);
    }

    async getById(id: string, tenantId: string) {
        const appointment = await appointmentRepository.findById(id, tenantId);
        if (!appointment) return null;
        const enriched = await this.enrichAppointmentsWithCampaigns([appointment], tenantId);
        return enriched[0];
    }

    /**
     * 🧠 Senior Logic: Enriches appointments with Campaign information manually 
     * (since a direct Prisma relation is missing in the schema)
     */
    private async enrichAppointmentsWithCampaigns(appointments: any[], tenantId: string) {
        const campaignIds = [...new Set(appointments.map(a => a.campaignId).filter(Boolean))];
        if (campaignIds.length === 0) return appointments;

        const campaigns = await prisma.campaign.findMany({
            where: { id: { in: campaignIds as string[] }, tenantId },
            select: { id: true, name: true }
        });

        const campaignMap = new Map(campaigns.map(c => [c.id, c.name]));

        return appointments.map(a => ({
            ...a,
            campaign: a.campaignId ? { id: a.campaignId, name: campaignMap.get(a.campaignId) || 'Unknown Campaign' } : null
        }));
    }

    async create(data: { contactId: string; tenantId: string; staffId?: string | null; serviceInterest?: string | null; campaignId?: string | null; startTime: string | Date; endTime: string | Date; notes?: string }) {
        let assignedStaffId = data.staffId;

        try {
            // 🤖 AUTO-ASSIGN LOGIC (Senior Design):
            if (!assignedStaffId) {
                assignedStaffId = await this.findFirstAvailableStaff(data.tenantId, new Date(data.startTime), new Date(data.endTime)) || null;
                console.log(`[AppointmentService] 🎯 Auto-Assignment: ${assignedStaffId ? `Staff ${assignedStaffId}` : 'No available staff, assigned to Admin (Unassigned)'}`);
            }

            console.log(`[AppointmentService] 💾 Attempting DB Create: Contact=${data.contactId}, Time=${data.startTime}`);
            
            const appointment = await withReconnect(() => appointmentRepository.create({
                ...data,
                staffId: assignedStaffId,
                startTime: new Date(data.startTime),
                endTime: new Date(data.endTime),
            }));

            console.log(`[AppointmentService] ✅ DB Success: Appointment ID #${appointment.id}`);

            eventBus.emitSystemEvent(SystemEvents.APPOINTMENT_CREATED, data.tenantId, {
                appointmentId: appointment.id,
                contactId: data.contactId,
                staffId: assignedStaffId
            });

            // 🔔 NOTIFY STAFF IMMEDIATELY
            await this.notifyStaff(appointment);

            // 📈 CRM: Update lead stage
            await contactService.deriveAndSetLeadStage(data.contactId, data.tenantId);

            return appointment;
        } catch (err) {
            console.error('[AppointmentService] ❌ CRITICAL: Database Creation Failed:', err);
            throw err;
        }
    }

    /**
     * Sends a WhatsApp notification to the assigned staff member
     */
    private async notifyStaff(appointment: any) {
        try {
            const tenant = await prisma.tenant.findUnique({ where: { id: appointment.tenantId } });

            if (!tenant?.phoneNumberId || !tenant?.accessToken) return;

            const meta = new MetaService(tenant.accessToken, tenant.phoneNumberId);

            const customerName = appointment.contact?.name || 'Local Customer';
            const dateStr = appointment.startTime.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
            const interest = appointment.serviceInterest ? `\nInterest: *${appointment.serviceInterest}*` : '';
            const staffName = appointment.staff?.name || 'Unassigned';

            const message = `🔔 *New Appointment Scheduled*\n\nCustomer: *${customerName}*\nTime: *${dateStr}*${interest}\nAssigned to: *${staffName}*\n\nCheck your dashboard for details.`;

            // 1. Notify Assigned Staff (if any)
            if (appointment.staff?.phoneNumber) {
                console.log(`[AppointmentService] 📱 Notifying staff ${appointment.staff.name} at ${appointment.staff.phoneNumber}`);
                await meta.sendMessage(appointment.staff.phoneNumber, message);
            }

            // 2. Notify Admin(s) - Find all staff with role ADMIN
            const admins = await prisma.staff.findMany({
                where: { tenantId: appointment.tenantId, role: 'ADMIN', isActive: true }
            });

            for (const admin of admins) {
                if (admin.phoneNumber && admin.phoneNumber !== appointment.staff?.phoneNumber) {
                    console.log(`[AppointmentService] 🛡️ Notifying Admin ${admin.name} at ${admin.phoneNumber}`);
                    await meta.sendMessage(admin.phoneNumber, `[ADMIN ALERT]\n${message}`);
                }
            }

            console.log(`[AppointmentService] ✅ Notification sequence complete.`);
        } catch (err) {
            console.error('[AppointmentService] Failed to send notifications:', err);
        }
    }

    /**
     * Notifies both the customer and the agent about an appointment status change
     */
    private async notifyStatusChange(appointment: any, oldStatus: string) {
        try {
            const tenantId = appointment.tenantId;
            const contactId = appointment.contactId;
            
            // 1. Find the active conversation to determine the channel
            const conversation = await chatRepository.findOrCreateConversation(contactId, tenantId);
            const channel = conversation.channel || 'WHATSAPP';

            const newStatus = appointment.status.toUpperCase();
            const customerName = appointment.contact?.name || 'Friend';
            const dateStr = new Date(appointment.startTime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
            const subject = appointment.serviceInterest || 'your appointment';

            // 📢 MESSAGE TO CUSTOMER (Using ChatService for Multi-Channel Support)
            let customerMsg = `👋 Hi ${customerName}, your appointment for *${subject}* on *${dateStr}* has been updated to: *${newStatus}*.`;
            if (newStatus === 'CONFIRMED') customerMsg += `\n\nWe look forward to seeing you! 🚀`;
            if (newStatus === 'CANCELLED') customerMsg += `\n\nPlease let us know if you would like to reschedule. 🙏`;

            console.log(`[AppointmentService] 📲 Notifying Customer via ${channel} status ${newStatus}`);
            await chatService.sendMessage(conversation.id, customerMsg, 'TEXT', tenantId);

            // 👔 MESSAGE TO AGENT (Always WhatsApp)
            if (appointment.staff?.phoneNumber) {
                const agentMsg = `🔔 *Appointment Update*\n\nThe appointment for *${customerName}* (${subject}) has been updated to *${newStatus}*.\nTime: ${dateStr}`;
                console.log(`[AppointmentService] 💼 Notifying Agent ${appointment.staff.name} of status ${newStatus}`);
                await chatService.sendMessageToPhone(appointment.staff.phoneNumber, agentMsg, tenantId);
            }
        } catch (err) {
            console.error('[AppointmentService] Failed to send status change notifications:', err);
        }
    }

    /**
     * Finds the first available active staff member for a given time slot.
     */
    private async findFirstAvailableStaff(tenantId: string, start: Date, end: Date): Promise<string | null> {
        const prisma = (await import('../config/database')).default;
        
        // 1. Get all active staff
        const staff = await prisma.staff.findMany({
            where: { tenantId, isActive: true }
        });

        if (staff.length === 0) return null;

        // 2. Check each staff's schedule
        for (const s of staff) {
            const collision = await prisma.appointment.findFirst({
                where: {
                    staffId: s.id,
                    status: { notIn: ['CANCELLED', 'NOSHOW'] },
                    OR: [
                        { startTime: { lt: end, gte: start } }, // Starts during the slot
                        { endTime: { gt: start, lte: end } },   // Ends during the slot
                        { startTime: { lte: start }, endTime: { gte: end } } // Spans across the entire slot
                    ]
                }
            });

            if (!collision) return s.id;
        }

        return null; // All staff busy
    }

    /**
     * Process an AI-detected booking intent
     */
    async createFromChat(tenantId: string, contactId: string, bookingData: { date: string, time: string, interest?: string, campaignId?: string, notes?: string }) {
        try {
            console.log(`[AppointmentService] 🤖 AI Request Received: Date=${bookingData.date}, Time=${bookingData.time}, Contact=${contactId}`);
            // Parse date and time (Ensure :00 for seconds if missing)
            const timeStr = bookingData.time.includes(':') && bookingData.time.split(':').length === 2 
                ? `${bookingData.time}:00` 
                : bookingData.time;

            const startTime = new Date(`${bookingData.date}T${timeStr}`);
            if (isNaN(startTime.getTime())) throw new Error(`Invalid date/time format from AI: ${bookingData.date}T${timeStr}`);

            // Default duration: 1 hour
            const endTime = new Date(startTime.getTime() + 60 * 60 * 1000);

            // 🎯 SMART RESCHEDULING (Senior Implementation)
            // If the user already has a FUTURE scheduled appointment, we Update it instead of creating a duplicate.
            const existing = await appointmentRepository.findLatestForContact(contactId, tenantId);

            if (existing) {
                console.log(`[AppointmentService] 🔄 Rescheduling existing appointment ${existing.id} to ${startTime}`);
                return await withReconnect(() => this.update(existing.id, tenantId, {
                    startTime,
                    endTime,
                    serviceInterest: bookingData.interest || (existing as any).serviceInterest,
                    notes: (bookingData.notes || "Rescheduled via AI") + ` (Prev: ${existing.startTime.toLocaleString()})`
                }));
            }

            // Create new if no active future appointment found
            return await this.create({
                tenantId,
                contactId,
                startTime,
                endTime,
                serviceInterest: bookingData.interest,
                campaignId: bookingData.campaignId,
                notes: bookingData.notes || "Booked via AI Assistant"
            });
        } catch (err) {
            console.error('[AppointmentService] createFromChat failed:', err);
            return null;
        }
    }

    async update(id: string, tenantId: string, data: any) {
        // Fetch current to detect status change
        const current = await (prisma as any).appointment.findUnique({
            where: { id },
            select: { status: true }
        });

        const updateData: any = { ...data };
        if (updateData.startTime) updateData.startTime = new Date(updateData.startTime);
        if (updateData.endTime) updateData.endTime = new Date(updateData.endTime);
        
        // Ensure staffId can be set to null if intended (Unassigned)
        if (updateData.staffId === 'unassigned' || updateData.staffId === null) {
            updateData.staffId = null;
        }

        const appointment = await appointmentRepository.update(id, updateData);

        // 🔔 NOTIFY ON STATUS CHANGE
        if (data.status && current && data.status.toUpperCase() !== current.status.toUpperCase()) {
            console.log(`[AppointmentService] 🔔 Status change detected (${current.status} -> ${data.status}). Triggering notifications.`);
            await this.notifyStatusChange(appointment, current.status);
        }

        // 📈 CRM: Update lead stage
        await contactService.deriveAndSetLeadStage(appointment.contactId, tenantId);

        return appointment;
    }
}

export const appointmentService = new AppointmentService();
