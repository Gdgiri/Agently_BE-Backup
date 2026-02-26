
import { Response, NextFunction } from 'express';
import { TenantRequest } from '../middlewares/tenantResolver';
import { campaignService } from '../services/campaignService';

export class CampaignController {
    async getAll(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const campaigns = await campaignService.getAll(req.tenant!.id);
            res.json({ success: true, data: campaigns });
        } catch (error) { next(error); }
    }

    async getById(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const campaign = await campaignService.getById(req.params.id, req.tenant!.id);
            if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
            res.json({ success: true, data: campaign });
        } catch (error) { next(error); }
    }

    async create(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const campaign = await campaignService.create({ ...req.body, tenantId: req.tenant!.id });
            res.status(201).json({ success: true, data: campaign });
        } catch (error) { next(error); }
    }

    async execute(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const result = await campaignService.execute(req.params.id, req.tenant!.id);
            res.json({ success: true, data: result });
        } catch (error) { next(error); }
    }

    async update(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const campaign = await campaignService.update(req.params.id, req.tenant!.id, req.body);
            res.json({ success: true, data: campaign });
        } catch (error) { next(error); }
    }

    async delete(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            await campaignService.delete(req.params.id, req.tenant!.id);
            res.json({ success: true, message: 'Campaign deleted successfully' });
        } catch (error) { next(error); }
    }
}

export const campaignController = new CampaignController();
