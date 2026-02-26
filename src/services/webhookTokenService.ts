import prisma from '../config/database';
import { generateWebhookToken, maskToken } from '../utils/webhookToken';

const WEBHOOK_TOKEN_KEY = 'webhook_token';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildWebhookUrl(token: string): string {
    const base = (process.env.BASE_URL ?? 'http://localhost:5000').replace(/\/$/, '');
    return `${base}/api/v1/webhooks/orders/${token}`;
}

// ─── Service ──────────────────────────────────────────────────────────────────

/**
 * Returns the existing webhook token for a tenant, or creates one if missing.
 * Uses Prisma upsert so it's idempotent and race-condition safe.
 */
export async function getOrCreateWebhookToken(tenantId: string): Promise<string> {
    // Try to find an existing token first (fast path)
    const existing = await prisma.tenantSetting.findUnique({
        where: { tenantId_key: { tenantId, key: WEBHOOK_TOKEN_KEY } },
    });

    if (existing) {
        console.log(`[WebhookTokenService] Found existing token for tenantId="${tenantId}" → ${maskToken(existing.value)}`);
        return existing.value;
    }

    // Generate a fresh token and persist it
    const newToken = generateWebhookToken();

    await prisma.tenantSetting.upsert({
        where: { tenantId_key: { tenantId, key: WEBHOOK_TOKEN_KEY } },
        create: { tenantId, key: WEBHOOK_TOKEN_KEY, value: newToken },
        update: {}, // no-op if someone beat us to it (race condition guard)
    });

    console.log(`[WebhookTokenService] Created token for tenantId="${tenantId}" → ${maskToken(newToken)}`);
    return newToken;
}

/**
 * Regenerates and overwrites the webhook token for a tenant.
 * Old token is immediately invalidated — any in-flight webhooks using the old
 * URL will start returning 401 after this call.
 */
export async function regenerateWebhookToken(tenantId: string): Promise<string> {
    const newToken = generateWebhookToken();

    await prisma.tenantSetting.upsert({
        where: { tenantId_key: { tenantId, key: WEBHOOK_TOKEN_KEY } },
        create: { tenantId, key: WEBHOOK_TOKEN_KEY, value: newToken },
        update: { value: newToken },
    });

    console.log(`[WebhookTokenService] Regenerated token for tenantId="${tenantId}" → ${maskToken(newToken)}`);
    return newToken;
}

/**
 * Looks up a tenant by its webhook token.
 * Returns { tenantId } if found, null if token is invalid/unknown.
 * Used by the webhook receiver middleware.
 */
export async function findTenantByToken(token: string): Promise<{ tenantId: string } | null> {
    if (!token || !token.startsWith('wh_tok_')) return null;

    const setting = await prisma.tenantSetting.findFirst({
        where: { key: WEBHOOK_TOKEN_KEY, value: token },
        select: { tenantId: true },
    });

    return setting ? { tenantId: setting.tenantId } : null;
}

// ─── Re-export URL builder for use in controller ─────────────────────────────
export { buildWebhookUrl };
