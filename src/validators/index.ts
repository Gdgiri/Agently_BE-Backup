
import { z } from 'zod';

// --- Auth ---
export const loginSchema = z.object({
    body: z.object({
        email: z.string().email('Invalid email'),
        password: z.string().min(6, 'Password must be at least 6 characters'),
    }),
});

export const registerSchema = z.object({
    body: z.object({
        email: z.string().email(),
        password: z.string().min(6),
        name: z.string().min(2),
        tenantName: z.string().min(2),
    }),
});

// --- Contacts ---
export const createContactSchema = z.object({
    body: z.object({
        phoneNumber: z.string().min(10),
        name: z.string().optional(),
    }),
});

// --- Tags ---
export const createTagSchema = z.object({
    body: z.object({
        name: z.string().min(1),
        color: z.string().optional(),
    }),
});

// --- Templates ---

export const createTemplateSchema = z.object({
    body: z.object({
        name: z.string().min(1),
        category: z.string().min(1),
        language: z.string().min(2),
        content: z.object({
            header: z.any().optional(),
            body: z.union([z.string().min(1), z.object({ text: z.string().min(1) })]),
            footer: z.union([z.string(), z.object({ text: z.string() })]).optional(),
            buttons: z.array(z.any()).optional(),
        }),
    }),
});

// --- Flows ---
export const createFlowSchema = z.object({
    body: z.object({
        name: z.string().min(1),
        triggerType: z.enum(['INBOUND_MESSAGE', 'ORDER_CREATED', 'APPOINTMENT_CREATED', 'TAG_ADDED', 'SCHEDULE']),
        isEnabled: z.boolean().optional(),
        nodes: z.array(z.object({
            id: z.string(),
            type: z.string(),
            data: z.any(),
            position: z.any().optional(),
        })),
        edges: z.array(z.object({
            id: z.string(),
            source: z.string(),
            target: z.string(),
            sourceHandle: z.string().nullable().optional(),
        })),
    }),
});

// --- Orders ---
export const createOrderSchema = z.object({
    body: z.object({
        contactId: z.string().uuid(),
        totalAmount: z.number().positive(),
        currency: z.string().default('USD'),
        items: z.array(z.object({
            productName: z.string().min(1),
            quantity: z.number().int().positive(),
            price: z.number().positive(),
        })),
    }),
});

// --- Appointments ---
export const createAppointmentSchema = z.object({
    body: z.object({
        contactId: z.string().uuid(),
        staffId: z.string().uuid().optional(),
        startTime: z.string().datetime(),
        endTime: z.string().datetime(),
        notes: z.string().optional(),
    }),
});

export const updateAppointmentSchema = z.object({
    body: z.object({
        staffId: z.string().uuid().optional(),
        startTime: z.string().datetime().optional(),
        endTime: z.string().datetime().optional(),
        status: z.string().optional(),
        notes: z.string().optional(),
    }),
});

// --- Messages ---
export const sendMessageSchema = z.object({
    body: z.object({
        conversationId: z.string().uuid(),
        content: z.string().min(1),
        type: z.enum(['TEXT', 'IMAGE', 'DOCUMENT', 'TEMPLATE']).default('TEXT'),
    }),
});

// --- Webhooks ---
export const registerWebhookSchema = z.object({
    body: z.object({
        url: z.string().url(),
        eventTypes: z.array(z.string()),
    }),
});

// --- AI ---
export const aiGenerateSchema = z.object({
    body: z.object({
        prompt: z.string().min(5),
        context: z.any().optional(),
    }),
});

// --- Public API ---
export const publicEventSchema = z.object({
    body: z.object({
        eventType: z.string().min(1),
        payload: z.any(),
    }),
});

// --- Campaigns ---
export const createCampaignSchema = z.object({
    body: z.object({
        name: z.string().min(1),
        templateId: z.string().uuid(),
        audience: z.object({
            tagIds: z.array(z.string().uuid()).optional(),
            contactIds: z.array(z.string().uuid()).optional(),
        }),
        scheduledAt: z.string().datetime().optional(),
    }),
});
