
import { Response, NextFunction } from 'express';
import { TenantRequest } from '../middlewares/tenantResolver';
import { webhookService } from '../services/webhookService';

export class WebhookController {
    async register(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const webhook = await webhookService.register({ ...req.body, tenantId: req.tenant!.id });
            res.status(201).json({ success: true, data: webhook });
        } catch (error) { next(error); }
    }

    async getAll(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const webhooks = await webhookService.getAll(req.tenant!.id);
            res.json({ success: true, data: webhooks });
        } catch (error) { next(error); }
    }

    async delete(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            await webhookService.delete(req.params.id, req.tenant!.id);
            res.json({ success: true });
        } catch (error) { next(error); }
    }
}

export const webhookController = new WebhookController();
