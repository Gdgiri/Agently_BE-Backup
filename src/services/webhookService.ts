
import axios from 'axios';
import { webhookRepository } from '../repositories/webhookRepository';
import { eventBus, SystemEvents } from '../events/eventBus';

export class WebhookService {
    constructor() {
        this.registerListeners();
    }

    private registerListeners() {
        Object.values(SystemEvents).forEach(event => {
            eventBus.on(event, (data) => this.dispatchWebhooks(event, data));
        });
    }

    async register(data: { url: string; eventTypes: string[]; tenantId: string }) {
        return webhookRepository.create(data);
    }

    async getAll(tenantId: string) {
        return webhookRepository.findAll(tenantId);
    }

    async delete(id: string, tenantId: string) {
        return webhookRepository.delete(id, tenantId);
    }

    private async dispatchWebhooks(eventType: string, data: any) {
        const { tenantId, payload } = data;

        try {
            const subscriptions = await webhookRepository.findAll(tenantId);
            const relevant = subscriptions.filter((sub: any) => {
                const types = sub.eventTypes as string[];
                return types.includes(eventType);
            });

            for (const sub of relevant) {
                this.sendWebhook(sub.url, eventType, payload, tenantId);
            }
        } catch (error) {
            console.error(`[WebhookService] Error dispatching webhooks for ${eventType}:`, error);
        }
    }

    private async sendWebhook(url: string, eventType: string, payload: any, tenantId: string, retries = 3) {
        for (let attempt = 1; attempt <= retries; attempt++) {
            try {
                await axios.post(url, {
                    event: eventType,
                    timestamp: new Date().toISOString(),
                    data: payload,
                }, {
                    timeout: 10000,
                    headers: { 'Content-Type': 'application/json' }
                });

                await webhookRepository.logEvent({
                    eventType,
                    payload: { url, attempt, ...payload },
                    status: 'PROCESSED',
                });

                console.log(`[WebhookService] Delivered ${eventType} to ${url} (attempt ${attempt})`);
                return;
            } catch (error: any) {
                console.error(`[WebhookService] Failed attempt ${attempt} for ${url}: ${error.message}`);

                if (attempt === retries) {
                    await webhookRepository.logEvent({
                        eventType,
                        payload: { url, error: error.message, ...payload },
                        status: 'FAILED',
                    });
                }

                // Wait before retry
                await new Promise(resolve => setTimeout(resolve, attempt * 2000));
            }
        }
    }
}

export const webhookService = new WebhookService();
