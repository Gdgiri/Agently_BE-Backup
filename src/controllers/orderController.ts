
import { Response, NextFunction } from 'express';
import { TenantRequest } from '../middlewares/tenantResolver';
import { orderService } from '../services/orderService';

export class OrderController {
    async getAll(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const orders = await orderService.getAll(req.tenant!.id);
            res.json({ success: true, data: orders });
        } catch (error) { next(error); }
    }

    async getById(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const order = await orderService.getById(req.params.id, req.tenant!.id);
            if (!order) return res.status(404).json({ error: 'Order not found' });
            res.json({ success: true, data: order });
        } catch (error) { next(error); }
    }

    async create(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const order = await orderService.create({ ...req.body, tenantId: req.tenant!.id });
            res.status(201).json({ success: true, data: order });
        } catch (error) { next(error); }
    }

    async updateStatus(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const { id } = req.params;
            const { status } = req.body;
            if (!status) return res.status(400).json({ error: 'Status is required' });

            const order = await orderService.updateStatus(id, status, req.tenant!.id);
            res.json({ success: true, data: order });
        } catch (error) { next(error); }
    }
}

export const orderController = new OrderController();
