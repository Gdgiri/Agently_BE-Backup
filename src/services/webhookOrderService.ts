import { Prisma } from '@prisma/client';
import prisma from '../config/database';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface NormalisedWebhookOrder {
    clientId: string;
    orderId?: string;
    customerName?: string;
    phone?: string;
    total?: number;
    orderStatus?: string;
    paymentStatus?: string;
    rawPayload: Prisma.InputJsonValue;
}

// ─── Universal Payload Normaliser ─────────────────────────────────────────────

/**
 * Supports BOTH flat and nested payload structures.
 *
 * Nested example (from client website):
 *   { event: "order.created", clientId: 26, data: { orderId: 306, displayOrderId: "ORD-10",
 *     totalAmount: 252, customer: { firstName: "Giri" } } }
 *
 * Status update example:
 *   { event: "order.shipped", data: { displayOrderId: "ORD-10",
 *     status: "shipped", paymentStatus: "paid" } }
 *
 * Flat example (legacy / simple):
 *   { orderId: "ORD-001", customer: "John", total: 100 }
 *
 * Strategy:
 *   1. If payload.data exists use it as the primary source
 *   2. Fall back to payload root for any missing field
 *   3. rawPayload always stores the full original body — never trimmed
 */
export function normalisePayload(
    body: Record<string, unknown>,
    clientIdFromHeader: string
): NormalisedWebhookOrder {

    // ── Determine primary data source (nested vs flat) ────────────────────────
    const data = (body.data && typeof body.data === 'object' && !Array.isArray(body.data))
        ? (body.data as Record<string, unknown>)
        : body;

    // ── clientId ──────────────────────────────────────────────────────────────
    const rawClientId = body.clientId ?? body.client_id ?? clientIdFromHeader;
    const clientId = String(rawClientId ?? 'unknown').trim() || 'unknown';

    // ── orderId ───────────────────────────────────────────────────────────────
    const rawOrderId =
        data.displayOrderId ??
        data.orderId ??
        data.id ??
        data.order_id ??
        (data !== body ? body.orderId ?? body.id ?? body.order_id : undefined);

    const orderId = rawOrderId !== undefined && rawOrderId !== null
        ? String(rawOrderId).trim() || undefined
        : undefined;

    // ── customerName ──────────────────────────────────────────────────────────
    const customerObj = data.customer as Record<string, unknown> | string | undefined;

    let customerName: string | undefined;
    if (customerObj && typeof customerObj === 'object') {
        const firstName = (customerObj.firstName as string | undefined) ?? '';
        const lastName = (customerObj.lastName as string | undefined) ?? '';
        const fullName = (customerObj.name as string | undefined) ?? '';
        customerName = (fullName || `${firstName} ${lastName}`.trim()) || undefined;
    } else if (typeof customerObj === 'string' && customerObj.trim()) {
        customerName = customerObj.trim();
    } else {
        const fallback =
            data.customer_name ??
            data.name ??
            (data !== body ? body.customer ?? body.customer_name ?? body.name : undefined);
        customerName = fallback !== undefined ? String(fallback).trim() || undefined : undefined;
    }

    // ── phone ─────────────────────────────────────────────────────────────────
    const rawPhone =
        data.phone ??
        data.mobile ??
        data.contact ??
        data.phoneNumber ??
        (data !== body ? body.phone ?? body.mobile ?? body.contact : undefined);

    const phone = rawPhone !== undefined && rawPhone !== null
        ? String(rawPhone).trim() || undefined
        : undefined;

    // ── total ─────────────────────────────────────────────────────────────────
    const rawTotal =
        data.totalAmount ??
        data.total ??
        data.amount ??
        data.price ??
        (data !== body ? body.total ?? body.totalAmount ?? body.amount ?? body.price : undefined);

    const total = rawTotal !== undefined && rawTotal !== null
        ? parseFloat(String(rawTotal))
        : undefined;

    // ── orderStatus ───────────────────────────────────────────────────────────
    // Checks: data.orderStatus → data.status → data.order_status
    // Also parsed from event name: "order.shipped" → orderStatus = "shipped"
    const rawOrderStatus =
        data.orderStatus ??
        data.status ??
        data.order_status ??
        (data !== body ? body.orderStatus ?? body.status ?? body.order_status : undefined);

    const eventName = body.event as string | undefined;
    const eventSuffix = eventName?.includes('.')
        ? eventName.split('.').slice(1).join('.')
        : undefined;

    const orderStatus = rawOrderStatus !== undefined && rawOrderStatus !== null
        ? String(rawOrderStatus).trim().toLowerCase() || undefined
        : (eventSuffix && eventSuffix !== 'created' ? eventSuffix.toLowerCase() : undefined);

    // ── paymentStatus ─────────────────────────────────────────────────────────
    const rawPaymentStatus =
        data.paymentStatus ??
        data.payment_status ??
        data.paymentState ??
        (data !== body ? body.paymentStatus ?? body.payment_status : undefined);

    const paymentStatus = rawPaymentStatus !== undefined && rawPaymentStatus !== null
        ? String(rawPaymentStatus).trim().toLowerCase() || undefined
        : undefined;

    console.log('[WebhookOrderService] Normalised →', {
        clientId, orderId, customerName, phone,
        total: (total !== undefined && !isNaN(total)) ? total : undefined,
        orderStatus,
        paymentStatus,
    });

    return {
        clientId,
        orderId,
        customerName: customerName || undefined,
        phone,
        total: (total !== undefined && !isNaN(total)) ? total : undefined,
        orderStatus,
        paymentStatus,
        rawPayload: body as Prisma.InputJsonValue,
    };
}

// ─── Service ──────────────────────────────────────────────────────────────────

/**
 * Upserts a webhook order keyed on [clientId + orderId].
 *
 * ─ Same orderId + clientId already exists → UPDATE (patch changed fields only)
 *   → createdAt preserved, id preserved, no duplicate row
 *
 * ─ No matching row → INSERT (like before)
 *
 * ─ orderId missing → always INSERT (cannot deduplicate without a key)
 *
 * This means status-update webhooks with the same orderId just patch the
 * existing record instead of producing duplicates.
 */
export async function saveWebhookOrder(d: NormalisedWebhookOrder) {
    console.log(
        `[WebhookOrderService] Upserting — clientId="${d.clientId}" orderId="${d.orderId ?? 'N/A'}" ` +
        `orderStatus="${d.orderStatus ?? '-'}" paymentStatus="${d.paymentStatus ?? '-'}"`
    );

    // No orderId → cannot key an upsert reliably, just insert
    if (!d.orderId) {
        const record = await prisma.webhookOrder.create({
            data: {
                clientId: d.clientId,
                customerName: d.customerName,
                phone: d.phone,
                total: d.total,
                orderStatus: d.orderStatus,
                paymentStatus: d.paymentStatus,
                rawPayload: d.rawPayload as Prisma.InputJsonValue,
                source: 'webhook',
            },
        });
        console.log(`[WebhookOrderService] Created (no orderId) id="${record.id}"`);
        return record;
    }

    // Upsert on @@unique([clientId, orderId])
    const record = await prisma.webhookOrder.upsert({
        where: {
            clientId_orderId: {
                clientId: d.clientId,
                orderId: d.orderId,
            },
        },
        create: {
            clientId: d.clientId,
            orderId: d.orderId,
            customerName: d.customerName,
            phone: d.phone,
            total: d.total,
            orderStatus: d.orderStatus,
            paymentStatus: d.paymentStatus,
            rawPayload: d.rawPayload as Prisma.InputJsonValue,
            source: 'webhook',
        },
        update: {
            // Only overwrite fields actually present in the incoming payload
            // This way a status-only update won't blank out customer/total
            ...(d.customerName !== undefined && { customerName: d.customerName }),
            ...(d.phone !== undefined && { phone: d.phone }),
            ...(d.total !== undefined && { total: d.total }),
            ...(d.orderStatus !== undefined && { orderStatus: d.orderStatus }),
            ...(d.paymentStatus !== undefined && { paymentStatus: d.paymentStatus }),
            rawPayload: d.rawPayload as Prisma.InputJsonValue,
        },
    });

    console.log(`[WebhookOrderService] Upserted id="${record.id}" updatedAt=${record.updatedAt.toISOString()}`);
    return record;
}
