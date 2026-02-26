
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
        const { from, body } = req.body;
        const tenant = req.tenant;

        console.log(`[Debug] Simulating inbound for tenant: ${tenant.name} (${tenant.id})`);

        const wabaId = tenant.wabaId || 'SIMULATED';
        const phoneNumber = from || '6590000000';
        const messageBody = body || 'Simulated message at ' + new Date().toLocaleTimeString();

        await chatService.handleInboundMessage(wabaId, phoneNumber, messageBody, 'sim-' + Date.now());

        res.json({ success: true, message: 'Simulation triggered' });
    } catch (error: any) {
        console.error('[Debug] Simulation failed:', error);
        res.status(500).json({ error: error.message });
    }
});

export default router;
