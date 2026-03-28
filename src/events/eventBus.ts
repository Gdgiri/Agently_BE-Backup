
import { EventEmitter } from 'events';

export enum SystemEvents {
    MESSAGE_RECEIVED = 'MESSAGE_RECEIVED',
    ORDER_CREATED = 'ORDER_CREATED',
    APPOINTMENT_CREATED = 'APPOINTMENT_CREATED',
    TAG_ADDED = 'TAG_ADDED',
    TEMPLATE_STATUS_CHANGED = 'TEMPLATE_STATUS_CHANGED',
    CAMPAIGN_UPDATED = 'CAMPAIGN_UPDATED',
    TYPING_STATUS = 'TYPING_STATUS',
    LEAD_CREATED = 'lead.created',
    LEAD_ENRICHED = 'lead.enriched',
    LEAD_SCORED = 'lead.scored',
    ORDER_UPDATED = 'ORDER_UPDATED'
}

class EventBus extends EventEmitter {
    private static instance: EventBus;

    private constructor() {
        super();
    }

    public static getInstance(): EventBus {
        if (!EventBus.instance) {
            EventBus.instance = new EventBus();
        }
        return EventBus.instance;
    }

    public emitSystemEvent(event: SystemEvents, tenantId: string, payload: any) {
        console.log(`[EventBus] Emitting ${event} for tenant ${tenantId}`);
        this.emit(event, { tenantId, payload });
    }
}

export const eventBus = EventBus.getInstance();
