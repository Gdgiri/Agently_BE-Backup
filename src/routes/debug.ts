
import { Router } from 'express';
import { chatService } from '../services/chatService';
import { resolveTenant } from '../middlewares/tenantResolver';

const router = Router();

// Endpoint for frontend to send logs to backend terminal
router.post('/log', (req, res) => {
    const { msg, data, timestamp } = req.body;
    console.log(`[FE-LOG][${timestamp}] ${msg}`, data || '');
    res.sendStatus(200);
});

// Endpoint to simulate an inbound message for the current tenant
router.post('/simulate-inbound', resolveTenant, async (req: any, res) => {
    try {
        const { from, body, channel } = req.body;
        const tenant = req.tenant;

        console.log(`[Debug] Simulating inbound for tenant: ${tenant.name} (${tenant.id}) on channel ${channel || 'WHATSAPP'}`);

        const messageBody = body || 'Simulated message at ' + new Date().toLocaleTimeString();
        const metaId = 'sim-' + Date.now();

        if (channel === 'INSTAGRAM') {
            const pageId = tenant.instagramPageId || 'IG-SIMULATED';
            const instagramId = from || 'ig-user-123';
            await chatService.handleInboundInstagramMessage(pageId, instagramId, messageBody, metaId);
        } else if (channel === 'FACEBOOK') {
            const pageId = tenant.facebookPageId || 'FB-SIMULATED';
            const facebookId = from || 'fb-user-123';
            await chatService.handleInboundFacebookMessage(pageId, facebookId, messageBody, metaId);
        } else {
            const wabaId = tenant.wabaId || 'SIMULATED';
            const phoneNumber = from || '6590000000';
            await chatService.handleInboundMessage(wabaId, phoneNumber, messageBody, metaId);
        }

        res.json({ success: true, message: 'Simulation triggered' });
    } catch (error: any) {
        console.error('[Debug] Simulation failed:', error);
        res.status(500).json({ error: error.message });
    }
});

export default router;
