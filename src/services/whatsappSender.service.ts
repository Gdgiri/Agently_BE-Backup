import axios from 'axios';
import axiosRetry from 'axios-retry';

export class WhatsappSenderService {
    private client: any;

    constructor(private accessToken: string, private phoneNumberId: string) {
        this.client = axios.create({
            baseURL: `https://graph.facebook.com/v19.0/${this.phoneNumberId}`,
            headers: {
                Authorization: `Bearer ${this.accessToken}`,
                'Content-Type': 'application/json',
            },
        });

        // Setup retry logic for production reliability
        axiosRetry(this.client, {
            retries: 3,
            retryDelay: axiosRetry.exponentialDelay,
            retryCondition: (error) => {
                // Retry on network errors or 5xx server errors
                return axiosRetry.isNetworkOrIdempotentRequestError(error) ||
                    (error.response ? error.response.status >= 500 : false);
            },
        });
    }

    /**
     * Send a template message to a single recipient
     */
    async sendTemplate(to: string, templateName: string, languageCode: string, components: any[] = []) {
        try {
            const response = await this.client.post('/messages', {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to,
                type: 'template',
                template: {
                    name: templateName,
                    language: { code: languageCode },
                    components,
                },
            });
            return { success: true, data: response.data };
        } catch (error: any) {
            const metaError = error.response?.data?.error || { message: error.message };
            console.error(`[WhatsappSenderService] Failed to send template to ${to}:`, metaError);
            return {
                success: false,
                error: metaError.message || 'Unknown error',
                code: metaError.code
            };
        }
    }

    /**
     * Send a plain text message
     */
    async sendText(to: string, text: string) {
        try {
            const response = await this.client.post('/messages', {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to,
                type: 'text',
                text: { body: text },
            });
            return { success: true, data: response.data };
        } catch (error: any) {
            const metaError = error.response?.data?.error || { message: error.message };
            console.error(`[WhatsappSenderService] Failed to send text to ${to}:`, metaError);
            return {
                success: false,
                error: metaError.message || 'Unknown error',
                code: metaError.code
            };
        }
    }
}
