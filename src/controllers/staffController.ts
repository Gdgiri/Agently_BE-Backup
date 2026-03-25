
import { Response, NextFunction } from 'express';
import { TenantRequest } from '../middlewares/tenantResolver';
import prisma from '../config/database';

export class StaffController {
    /**
     * Get all staff members for a tenant
     */
    async getAll(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const tenantId = req.tenant!.id;
            const staff = await prisma.staff.findMany({
                where: { tenantId },
                include: { 
                    _count: { 
                        select: { appointments: true, mapLeads: true } 
                    } 
                },
                orderBy: { name: 'asc' }
            });
            res.json({ success: true, data: staff });
        } catch (error) { next(error); }
    }

    /**
     * Create/Onboard new staff
     */
    async create(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const tenantId = req.tenant!.id;
            const { name, phoneNumber, role } = req.body;
            
            const staff = await prisma.staff.create({
                data: {
                    name,
                    phoneNumber,
                    role,
                    tenantId
                }
            });
            
            res.status(201).json({ success: true, data: staff });
        } catch (error) { next(error); }
    }

    /**
     * Update staff status or details
     */
    async update(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const { id } = req.params;
            const staff = await prisma.staff.update({
                where: { id },
                data: req.body
            });
            res.json({ success: true, data: staff });
        } catch (error) { next(error); }
    }
}

export const staffController = new StaffController();
