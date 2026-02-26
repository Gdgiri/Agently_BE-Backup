
import { Response, NextFunction } from 'express';
import { TenantRequest } from '../middlewares/tenantResolver';
import { contactService } from '../services/contactService';
import { orderService } from '../services/orderService';
import { appointmentService } from '../services/appointmentService';
import { eventBus, SystemEvents } from '../events/eventBus';

export class PublicController {
    // POST /public/events — generic event from POS/SaaS
    async onEvent(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const { eventType, payload } = req.body;
            eventBus.emitSystemEvent(eventType as SystemEvents, req.tenant!.id, payload);
            res.json({ success: true, message: 'Event received' });
        } catch (error) { next(error); }
    }

    // POST /public/orders — POS order creation
    async createOrder(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const order = await orderService.create({ ...req.body, tenantId: req.tenant!.id });
            res.status(201).json({ success: true, data: order });
        } catch (error) { next(error); }
    }

    // POST /public/appointments
    async createAppointment(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const appointment = await appointmentService.create({ ...req.body, tenantId: req.tenant!.id });
            res.status(201).json({ success: true, data: appointment });
        } catch (error) { next(error); }
    }

    // POST /public/contacts
    async upsertContact(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const contact = await contactService.upsert(req.body.phoneNumber, req.tenant!.id, req.body.name);
            res.json({ success: true, data: contact });
        } catch (error) { next(error); }
    }
}

export const publicController = new PublicController();
