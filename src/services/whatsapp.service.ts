import axios from 'axios';

export class WhatsappService {
    private readonly baseUrl = 'https://graph.facebook.com/v19.0';

    /**
     * Send a simple text message with an optional media URL
     */
    async sendMessage(accessToken: string, phoneNumberId: string, to: string, message: string, mediaUrl?: string) {
        try {
            const headers = {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            };

            let payload: any = {
                messaging_product: 'whatsapp',
                to: to,
            };

            const cleanMediaUrl = mediaUrl?.trim();

            if (cleanMediaUrl) {
                // If mediaUrl is provided, we send an image or video depending on the extension
                const isVideo = cleanMediaUrl.match(/\.(mp4|3gp|mov)$/i);
                payload.type = isVideo ? 'video' : 'image';
                payload[payload.type] = {
                    link: cleanMediaUrl,
                    caption: message
                };
            } else {
                payload.type = 'text';
                payload.text = { body: message };
            }

            const response = await axios.post(`${this.baseUrl}/${phoneNumberId}/messages`, payload, { headers });
            return { success: true, data: response.data };
        } catch (error: any) {
            const errorData = error.response?.data?.error || {};
            console.error(`[WhatsappService] FAILED to ${to}:`, JSON.stringify(errorData, null, 2));
            return {
                success: false,
                error: errorData.message || error.message,
                code: errorData.code
            };
        }
    }

    /**
     * Utility to add delay between sends
     */
    delay(ms: number) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

export const whatsappService = new WhatsappService();
