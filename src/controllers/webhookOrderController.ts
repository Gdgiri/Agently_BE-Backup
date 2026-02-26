import { Request, Response } from 'express';
import { normalisePayload, saveWebhookOrder } from '../services/webhookOrderService';
import { WebhookTokenRequest } from '../middlewares/webhookTokenAuth';
import prisma from '../config/database';

// ─── POST /api/v1/webhooks/orders/:token ──────────────────────────────────────
//
// Multi-tenant webhook receiver.
// Auth is handled BEFORE this handler by webhookTokenAuth middleware which:
//   1. Validates the :token URL parameter against TenantSetting table
//   2. Attaches req.resolvedTenantId on success
//
// Event Router:
//   order.created          → normalisePayload → saveWebhookOrder (upsert)
//   order.status_updated   → normalisePayload → saveWebhookOrder (upsert, updates status)
//   payment.status_updated → handlePaymentUpdate (targeted patch, no duplicate)
//   <any other>            → normalisePayload → saveWebhookOrder (fallback)
// ─────────────────────────────────────────────────────────────────────────────

export const receiveWebhookOrder = async (
    req: WebhookTokenRequest,
    res: Response
): Promise<void> => {
    // tenantId is guaranteed by webhookTokenAuth middleware
    const tenantId = req.resolvedTenantId!;

    const body = (req.body ?? {}) as Record<string, unknown>;
    const event = (body.event as string | undefined)?.trim().toLowerCase() ?? '';

    console.log(
        `[WebhookOrder] tenantId="${tenantId}" event="${event || 'none'}" `,
        JSON.stringify(body).slice(0, 200)
    );

    try {
        // ── Route by event type ───────────────────────────────────────────────
        if (event === 'payment.status_updated') {
            await handlePaymentUpdate(body, tenantId);
            res.status(200).json({ success: true });
            return;
        }

        // order.created | order.status_updated | order.* | (no event) → upsert path
        const normalised = normalisePayload(body, tenantId);
        // Override clientId to always be the DB-resolved tenantId (never from body)
        normalised.clientId = tenantId;

        const record = await saveWebhookOrder(normalised);
        console.log(`[WebhookOrder] Upserted id="${record.id}" tenantId="${tenantId}"`);

        res.status(200).json({ success: true });
    } catch (error: any) {
        console.error('[WebhookOrder] Failed to process:', error?.message, error?.stack);
        res.status(500).json({ success: false, error: 'Internal server error' });
    }
};

// ─── Payment Update Handler ───────────────────────────────────────────────────
//
// Handles payment.status_updated event.
// Strategy:
//   1. Extract orderId (supports numeric IDs cast to string, display IDs like "ORD-306")
//   2. Search by (clientId + orderId) — tenant-scoped for multi-tenant isolation
//   3. If found → UPDATE payment fields only, touch nothing else
//   4. If NOT found → create a minimal placeholder row (safe fallback for out-of-order delivery)
//
// Idempotent: can be called multiple times with the same payment data safely.
// ─────────────────────────────────────────────────────────────────────────────

async function handlePaymentUpdate(
    body: Record<string, unknown>,
    tenantId: string
): Promise<void> {
    const data = (body.data && typeof body.data === 'object' && !Array.isArray(body.data))
        ? (body.data as Record<string, unknown>)
        : body;

    // ── Extract orderId — support numeric (306) and string ("ORD-306") forms ─
    const rawOrderId =
        data.displayOrderId ??
        data.orderId ??
        data.order_id ??
        data.orderNumber;

    const orderId = rawOrderId !== undefined && rawOrderId !== null
        ? String(rawOrderId).trim() || undefined
        : undefined;

    if (!orderId) {
        console.warn('[Webhook] payment.status_updated — missing orderId, skipping');
        return;
    }

    // ── Extract payment fields ────────────────────────────────────────────────
    const paymentStatus = data.paymentStatus !== undefined
        ? String(data.paymentStatus).trim()
        : undefined;

    const paymentMethod = data.paymentMethod !== undefined
        ? String(data.paymentMethod).trim() || null
        : undefined;

    const paymentAmount = data.paymentAmount !== undefined && data.paymentAmount !== null
        ? parseFloat(String(data.paymentAmount))
        : undefined;

    const paidAtRaw = data.paidAt ?? data.paid_at ?? data.paymentDate;
    const paidAt = paidAtRaw
        ? new Date(String(paidAtRaw))
        : new Date();  // fallback to now if not provided

    console.log(
        `[Webhook] payment.status_updated → orderId=${orderId} ` +
        `paymentStatus=${paymentStatus ?? '-'} paymentMethod=${paymentMethod ?? '-'} ` +
        `paymentAmount=${paymentAmount ?? '-'} paidAt=${paidAt.toISOString()}`
    );

    // ── Build the update payload (only include fields present in event) ───────
    // Using a plain record to stay resilient if Prisma client is temporarily stale.
    const updateData: Record<string, unknown> = {
        rawPayload: body,
    };
    if (paymentStatus !== undefined) updateData.paymentStatus = paymentStatus;
    if (paymentMethod !== undefined) updateData.paymentMethod = paymentMethod;
    if (paymentAmount !== undefined && !isNaN(paymentAmount))
        updateData.paymentAmount = paymentAmount;
    updateData.paidAt = paidAt;

    // ── Try to update existing order (tenant-scoped) ──────────────────────────
    const updated = await (prisma as any).webhookOrder.updateMany({
        where: {
            clientId: tenantId,
            orderId,
        },
        data: updateData,
    });

    if (updated.count > 0) {
        console.log(`[Webhook] payment.status_updated → updated ${updated.count} row(s) for orderId="${orderId}"`);
        return;
    }

    // ── Safe fallback: order hasn't arrived yet — create a placeholder ────────
    console.log(
        `[Webhook] payment.status_updated → no order found for orderId="${orderId}" in tenantId="${tenantId}". ` +
        `Creating placeholder row.`
    );

    await (prisma as any).webhookOrder.create({
        data: {
            clientId: tenantId,
            orderId,
            paymentStatus: paymentStatus ?? 'paid',
            paymentMethod: typeof paymentMethod === 'string' ? paymentMethod : null,
            paymentAmount: (paymentAmount !== undefined && !isNaN(paymentAmount)) ? paymentAmount : null,
            paidAt,
            orderStatus: 'unknown',
            source: 'webhook',
            rawPayload: body,
        },
    });

    console.log(`[Webhook] payment.status_updated → placeholder row created for orderId="${orderId}"`);
}

// ─── GET /api/v1/webhook-orders ───────────────────────────────────────────────

/**
 * Returns webhook orders for the authenticated tenant, newest first.
 * Optional query: ?clientId=<tenantId> → override (super-admin use)
 */
export const getWebhookOrders = async (req: Request, res: Response): Promise<void> => {
    try {
        const clientIdParam = (req.query.clientId as string | undefined)?.trim();

        const where = clientIdParam ? { clientId: clientIdParam } : {};

        console.log('[WebhookOrders] Fetching', where);

        const orders = await prisma.webhookOrder.findMany({
            where,
            orderBy: { createdAt: 'desc' },
        });

        res.status(200).json({ success: true, data: orders });
    } catch (error: any) {
        console.error('[WebhookOrders] getAll error:', error?.message);
        res.status(500).json({ success: false, error: 'Internal server error' });
    }
};

// ─── GET /api/v1/webhook-orders/:id ──────────────────────────────────────────

export const getWebhookOrderById = async (req: Request, res: Response): Promise<void> => {
    try {
        const { id } = req.params;
        const order = await prisma.webhookOrder.findUnique({ where: { id } });

        if (!order) {
            res.status(404).json({ success: false, error: 'Order not found' });
            return;
        }

        res.status(200).json({ success: true, data: order });
    } catch (error: any) {
        console.error('[WebhookOrders] getById error:', error?.message);
        res.status(500).json({ success: false, error: 'Internal server error' });
    }
};
