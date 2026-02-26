import { Response } from 'express';
import { TenantRequest } from '../middlewares/tenantResolver';
import {
    getOrCreateWebhookToken,
    regenerateWebhookToken,
    buildWebhookUrl,
} from '../services/webhookTokenService';

// ─── GET /api/v1/settings/webhook-token ──────────────────────────────────────

/**
 * Returns the current webhook token and ready-to-use webhook URL for the
 * authenticated tenant. Creates a token if one doesn't exist yet.
 *
 * Auth required: Bearer JWT (resolved via resolveTenant middleware)
 *
 * Response:
 *   {
 *     success: true,
 *     token: "wh_tok_…",
 *     webhookUrl: "https://crm.com/api/v1/webhooks/orders/wh_tok_…",
 *     instructions: "Copy this URL and use it in your backend"
 *   }
 */
export const getWebhookToken = async (req: TenantRequest, res: Response): Promise<void> => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) {
            res.status(401).json({ success: false, error: 'Tenant context missing' });
            return;
        }

        const token = await getOrCreateWebhookToken(tenantId);
        const webhookUrl = buildWebhookUrl(token);

        res.status(200).json({
            success: true,
            token,
            webhookUrl,
            instructions: 'Copy this URL and POST your order payloads to it. No headers or secrets required.',
        });
    } catch (error: any) {
        console.error('[WebhookTokenController] getWebhookToken error:', error?.message);
        res.status(500).json({ success: false, error: 'Internal server error' });
    }
};

// ─── POST /api/v1/settings/webhook-token/regenerate ──────────────────────────

/**
 * Regenerates the webhook token for the authenticated tenant.
 * ⚠️  Old token is immediately invalidated. Update client backends promptly.
 *
 * Auth required: Bearer JWT
 */
export const regenerateWebhookTokenHandler = async (req: TenantRequest, res: Response): Promise<void> => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) {
            res.status(401).json({ success: false, error: 'Tenant context missing' });
            return;
        }

        const token = await regenerateWebhookToken(tenantId);
        const webhookUrl = buildWebhookUrl(token);

        res.status(200).json({
            success: true,
            token,
            webhookUrl,
            instructions: 'Token regenerated. Update your client backend webhook URL immediately. The old URL is now invalid.',
        });
    } catch (error: any) {
        console.error('[WebhookTokenController] regenerate error:', error?.message);
        res.status(500).json({ success: false, error: 'Internal server error' });
    }
};
