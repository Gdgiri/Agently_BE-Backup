
import { Response, NextFunction } from 'express';
import { TenantRequest } from '../middlewares/tenantResolver';
import { flowService } from '../services/flowService';

export class FlowController {
    async getAll(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const channel = req.query.channel as string;
            const flows = await flowService.getAll(req.tenant!.id, channel);
            res.json({ success: true, data: flows });
        } catch (error) { next(error); }
    }

    async getById(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const flow = await flowService.getById(req.params.id, req.tenant!.id);
            if (!flow) return res.status(404).json({ error: 'Flow not found' });
            res.json({ success: true, data: flow });
        } catch (error) { next(error); }
    }

    async create(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const flow = await flowService.create({ ...req.body, tenantId: req.tenant!.id });
            res.status(201).json({ success: true, data: flow });
        } catch (error) { next(error); }
    }

    async update(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const flow = await flowService.update(req.params.id, req.tenant!.id, req.body);
            res.json({ success: true, data: flow });
        } catch (error) { next(error); }
    }

    async delete(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            await flowService.delete(req.params.id, req.tenant!.id);
            res.json({ success: true });
        } catch (error) { next(error); }
    }

    async toggleEnabled(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const flow = await flowService.toggleEnabled(req.params.id, req.tenant!.id, req.body.isEnabled);
            res.json({ success: true, data: flow });
        } catch (error) { next(error); }
    }

    async testTrigger(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const result = await flowService.testTrigger(req.tenant!.id, req.body.text);
            res.json(result);
        } catch (error) { next(error); }
    }
}

export const flowController = new FlowController();
