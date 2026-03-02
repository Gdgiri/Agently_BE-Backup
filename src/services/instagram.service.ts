import axios from 'axios';

export class InstagramService {
    private readonly baseUrl = 'https://graph.facebook.com/v19.0';

    /**
     * Send a simple text message or media to an Instagram user
     * @param accessToken - Page Access Token
     * @param instagramPageId - The ID of the Instagram Professional account (or the linked Facebook Page ID depending on setup)
     * @param recipientId - The ASID or IGSID of the recipient
     * @param message - Text content
     * @param mediaUrl - Optional URL for image/video
     */
    async sendMessage(accessToken: string, instagramPageId: string, recipientId: string, message: string, mediaUrl?: string) {
        try {
            const headers = {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            };

            let payload: any = {
                recipient: { id: recipientId },
                message: {}
            };

            const cleanMediaUrl = mediaUrl?.trim();

            if (cleanMediaUrl) {
                const isVideo = cleanMediaUrl.match(/\.(mp4|3gp|mov)$/i);
                payload.message = {
                    attachment: {
                        type: isVideo ? 'video' : 'image',
                        payload: {
                            url: cleanMediaUrl,
                            is_reusable: true
                        }
                    }
                };

                // Note: Instagram doesn't support captions in the same way as WhatsApp for media attachments via this endpoint
                // If text is provided, we might need to send it as a separate message or use a specific template if supported.
                // For now, we'll send the media, and if there's text, we'll send it as a follow-up.
            } else {
                payload.message = { text: message };
            }

            const response = await axios.post(`${this.baseUrl}/${instagramPageId}/messages`, payload, { headers });

            // If there was media AND text, send text as a follow-up message
            if (cleanMediaUrl && message.trim()) {
                await axios.post(`${this.baseUrl}/${instagramPageId}/messages`, {
                    recipient: { id: recipientId },
                    message: { text: message }
                }, { headers });
            }

            return { success: true, data: response.data };
        } catch (error: any) {
            const errorData = error.response?.data?.error || {};
            console.error(`[InstagramService] FAILED to ${recipientId}:`, JSON.stringify(errorData, null, 2));
            return {
                success: false,
                error: errorData.message || error.message,
                code: errorData.code
            };
        }
    }

    delay(ms: number) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

export const instagramService = new InstagramService();
