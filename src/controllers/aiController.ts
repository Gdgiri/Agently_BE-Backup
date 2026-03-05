
import { Response, NextFunction } from 'express';
import { TenantRequest } from '../middlewares/tenantResolver';
import { aiService } from '../ai/aiService';

export class AIController {
    async generateFlow(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const result = await aiService.generateFlow(req.tenant!.id, req.body.prompt);
            res.json({ success: true, data: result });
        } catch (error) { next(error); }
    }

    async generateTemplate(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const result = await aiService.generateTemplate(req.tenant!.id, req.body.prompt);
            res.json({ success: true, data: result });
        } catch (error) { next(error); }
    }

    async generateRule(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const result = await aiService.generateRule(req.tenant!.id, req.body.prompt);
            res.json({ success: true, data: result });
        } catch (error) { next(error); }
    }

    async chatAssist(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const result = await aiService.chatAssist(req.tenant!.id, req.body.prompt, req.body.context);
            res.json({ success: true, data: result });
        } catch (error) { next(error); }
    }

    // ── Bot Studio endpoints ──

    async testPersona(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const { persona, message } = req.body;
            const result = await aiService.testPersona(req.tenant!.id, persona, message);
            res.json({ success: true, data: result });
        } catch (error) { next(error); }
    }


    async analyzeIntent(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const { message } = req.body;
            const result = await aiService.analyzeIntent(req.tenant!.id, message);
            res.json({ success: true, data: result });
        } catch (error) { next(error); }
    }

    async getSettings(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const result = await aiService.getAISettings(req.tenant!.id);
            res.json({ success: true, data: result });
        } catch (error) { next(error); }
    }

    async updateSettings(req: TenantRequest, res: Response, next: NextFunction) {
        try {
            const result = await aiService.updateAISettings(req.tenant!.id, req.body);
            res.json({ success: true, data: result });
        } catch (error) { next(error); }
    }
}

export const aiController = new AIController();
