
import { Response, NextFunction } from 'express';
import { TenantRequest } from '../middlewares/tenantResolver';
import { tenantService } from '../services/tenantService';

export class TenantController {
    async getSettings(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const tenant = await tenantService.getTenant(req.tenant!.id);
            res.json({ success: true, data: tenant });
        } catch (error) { next(error); }
    }

    async updateSettings(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            console.log('[TenantController] updateSettings body:', JSON.stringify(req.body));
            const tenant = await tenantService.updateSettings(req.tenant!.id, req.body);
            res.json({ success: true, data: tenant });
        } catch (error: any) {
            console.error('[TenantController] updateSettings error:', error.message, error);
            res.status(500).json({
                success: false,
                message: error.message || 'Failed to update settings'
            });
        }
    }


    async getApiKeys(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const keys = await tenantService.getApiKeys(req.tenant!.id);
            res.json({ success: true, data: keys });
        } catch (error) { next(error); }
    }

    async generateApiKey(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const { name } = req.body;
            const key = await tenantService.generateApiKey(req.tenant!.id, name);
            res.json({ success: true, data: key });
        } catch (error) { next(error); }
    }


    async revokeApiKey(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const { id } = req.params;
            await tenantService.revokeApiKey(id);
            res.json({ success: true, message: 'API key revoked' });
        } catch (error) { next(error); }
    }

    async testWhatsAppConnection(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const result = await tenantService.testConnection(req.tenant!.id);
            res.json(result);
        } catch (error) { next(error); }
    }
}

export const tenantController = new TenantController();
