
import { Response, NextFunction } from 'express';
import { TenantRequest } from '../middlewares/tenantResolver';
import { templateService } from '../services/templateService';

export class TemplateController {
    async getAll(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const templates = await templateService.getAll(req.tenant!.id);
            res.json({ success: true, data: templates });
        } catch (error) { next(error); }
    }


    async create(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const { components, content, autoSubmit, ...rest } = req.body;
            const templateData = {
                ...rest,
                content: content || components,
                tenantId: req.tenant!.id
            };

            if (autoSubmit === true) {
                const result = await templateService.createAndSubmit(templateData);
                if (result.metaSubmission && !result.metaSubmission.success) {
                    return res.status(422).json({ success: false, data: result });
                }
                return res.status(201).json({ success: true, data: result });
            } else {
                const template = await templateService.create(templateData);
                return res.status(201).json({ success: true, data: template });
            }
        } catch (error) { next(error); }
    }

    async submitToMeta(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const result = await templateService.submitToMeta(req.params.id as string, req.tenant!.id);
            if (!result.success) {
                const status = result.source === 'meta' ? 422 : 400;
                return res.status(status).json(result);
            }
            res.json({ success: true, data: result });
        } catch (error) { next(error); }
    }

    async delete(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const force = req.query.force === 'true';
            const result = await templateService.delete(req.params.id as string, req.tenant!.id, force);
            res.json(result);
        } catch (error) { next(error); }
    }


    async syncFromMeta(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const result = await templateService.syncFromMeta(req.tenant!.id);
            res.json({ success: true, data: result });
        } catch (error) { next(error); }
    }

    async syncOneFromMeta(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const result = await templateService.syncTemplateStatusFromMeta(req.params.id, req.tenant!.id);
            res.json({ success: true, data: result });
        } catch (error) { next(error); }
    }
}

export const templateController = new TemplateController();
