
// Event Listener Bootstrap
// Import all services that register event listeners

import { flowExecutor } from '../services/FlowExecutor';
import { webhookService } from '../services/webhookService';
import { notificationService } from '../services/notificationService';

export function bootstrapEventListeners() {
    console.log('[Bootstrap] Event listeners registered:');
    console.log('  ✓ FlowExecutor (MESSAGE_RECEIVED, ORDER_CREATED, APPOINTMENT_CREATED, TAG_ADDED)');
    console.log('  ✓ WebhookService (all system events)');
    
    // Force instantiation to register listeners
    void flowExecutor;
    void webhookService;
    void notificationService;
}
