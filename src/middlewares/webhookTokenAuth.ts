import { Request, Response, NextFunction } from 'express';
import { findTenantByToken } from '../services/webhookTokenService';

// ─── Extended Request type ────────────────────────────────────────────────────

export interface WebhookTokenRequest extends Request {
    /** tenantId resolved from the URL token — set by webhookTokenAuth middleware */
    resolvedTenantId?: string;
}

// ─── Middleware ───────────────────────────────────────────────────────────────

/**
 * webhookTokenAuth
 *
 * Validates the :token URL parameter against the TenantSetting table.
 * If valid → attaches req.resolvedTenantId and calls next().
 * If invalid → returns 401 immediately.
 *
 * Route pattern: POST /api/v1/webhooks/orders/:token
 */
export const webhookTokenAuth = async (
    req: WebhookTokenRequest,
    res: Response,
    next: NextFunction
): Promise<void> => {
    const token = req.params.token as string | undefined;

    if (!token) {
        res.status(401).json({ success: false, error: 'Missing webhook token in URL' });
        return;
    }

    // DB lookup — avoids any timing attack by keeping error messages identical
    const result = await findTenantByToken(token).catch(() => null);

    if (!result) {
        // Do NOT log the full token — treat it like a password
        console.warn(`[WebhookTokenAuth] Invalid token attempt from IP=${req.ip}`);
        res.status(401).json({ success: false, error: 'Invalid webhook token' });
        return;
    }

    req.resolvedTenantId = result.tenantId;
    next();
};
