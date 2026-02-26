
import { Request, Response } from 'express';
import { WhatsAppFlowService } from '../services/whatsappFlowService';

export class WhatsAppFlowWebhookHandler {
    async handle(req: Request, res: Response) {
        try {
            const body = req.body;
            const { tenantId } = req.params;

            // 1. Resolve tenant and their private key
            const prisma = (await import('../config/database')).default;
            const tenant = await prisma.tenant.findUnique({
                where: { id: tenantId }
            });

            // We expect the private key to be stored in the tenant record or environment
            // For now, let's look for a field 'flowPrivateKey' in tenant or fallback to ENV
            const privateKey = (tenant as any)?.flowPrivateKey || process.env.WHATSAPP_FLOW_PRIVATE_KEY;

            if (!privateKey) {
                console.error(`[FlowWebhook] No private key found for tenant ${tenantId}`);
                return res.status(500).json({ error: 'Endpoint not configured' });
            }

            // 2. Decrypt the request
            const { decryptedBody, aesKeyBuffer, initialVectorBuffer } = WhatsAppFlowService.decryptRequest(body, privateKey);

            console.log(`[FlowWebhook] Decrypted request:`, JSON.stringify(decryptedBody, null, 2));

            // 3. Handle the logic
            const responseData = await WhatsAppFlowService.handleFlowRequest(decryptedBody, tenantId);

            // 4. Encrypt the response
            const encryptedResponse = WhatsAppFlowService.encryptResponse(responseData, aesKeyBuffer, initialVectorBuffer);

            // 5. Send as plain text (Meta requirement)
            res.send(encryptedResponse);

        } catch (error: any) {
            console.error('[FlowWebhook] Error:', error);
            res.status(500).send('Internal Server Error');
        }
    }
}

export const whatsAppFlowWebhookHandler = new WhatsAppFlowWebhookHandler();
