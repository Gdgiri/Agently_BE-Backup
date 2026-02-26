
import { Response, NextFunction } from 'express';
import { TenantRequest } from '../middlewares/tenantResolver';
import { appointmentService } from '../services/appointmentService';

export class AppointmentController {
    async getAll(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const appointments = await appointmentService.getAll(req.tenant!.id);
            res.json({ success: true, data: appointments });
        } catch (error) { next(error); }
    }

    async getById(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const appointment = await appointmentService.getById(req.params.id, req.tenant!.id);
            if (!appointment) return res.status(404).json({ error: 'Appointment not found' });
            res.json({ success: true, data: appointment });
        } catch (error) { next(error); }
    }

    async create(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const appointment = await appointmentService.create({ ...req.body, tenantId: req.tenant!.id });
            res.status(201).json({ success: true, data: appointment });
        } catch (error) { next(error); }
    }

    async update(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const appointment = await appointmentService.update(req.params.id, req.tenant!.id, req.body);
            res.json({ success: true, data: appointment });
        } catch (error) { next(error); }
    }
}

export const appointmentController = new AppointmentController();
