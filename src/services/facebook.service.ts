import axios from 'axios';

export class FacebookService {
    private readonly baseUrl = 'https://graph.facebook.com/v19.0';

    /**
     * Send a simple text message or media to a Facebook user
     * @param accessToken - Page Access Token
     * @param pageId - The Facebook Page ID
     * @param recipientId - The PSID of the recipient
     * @param message - Text content
     * @param options - Additional options (mediaUrl, buttons, etc.)
     */
    async sendMessage(accessToken: string, pageId: string, recipientId: string, message: string, options?: any) {
        try {
            const headers = {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            };

            const endpoint = `${this.baseUrl}/${pageId}/messages`;
            console.log(`[FacebookService] SENDING to: ${endpoint}`);

            const mediaUrl = options?.mediaUrl;
            let buttons = options?.buttons;
            const cleanMediaUrl = mediaUrl?.trim();

            // 1. Handle Quick Replies (Native Buttons)
            if (buttons && buttons.length > 0 && !options.url) {
                return this.sendQuickReplies(accessToken, pageId, recipientId, message, buttons);
            }

            // 2. Handle Generic Template (Cards with image/buttons)
            if (cleanMediaUrl && buttons && buttons.length > 0) {
                return this.sendGenericTemplate(accessToken, pageId, recipientId, message, cleanMediaUrl, buttons);
            }

            // 3. Handle Standard Media or Text
            let payload: any = {
                recipient: { id: recipientId },
                messaging_type: "RESPONSE",
                message: {}
            };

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
            } else {
                payload.message = { text: message };
            }

            const response = await axios.post(endpoint, payload, { headers });

            // If there was media AND text, send text as a follow-up
            if (cleanMediaUrl && message.trim()) {
                await axios.post(endpoint, {
                    recipient: { id: recipientId },
                    messaging_type: "RESPONSE",
                    message: { text: message }
                }, { headers });
            }

            return { success: true, data: response.data };
        } catch (error: any) {
            const errorData = error.response?.data?.error || {};
            console.error(`[FacebookService] FAILED to ${recipientId}:`, JSON.stringify(errorData, null, 2));
            return {
                success: false,
                error: errorData.message || error.message,
                code: errorData.code
            };
        }
    }

    /**
     * Send native Messenger Quick Replies
     */
    async sendQuickReplies(accessToken: string, pageId: string, recipientId: string, text: string, buttons: any[]) {
        const payload = {
            recipient: { id: recipientId },
            messaging_type: "RESPONSE",
            message: {
                text: text,
                quick_replies: buttons.slice(0, 13).map(btn => ({
                    content_type: 'text',
                    title: btn.title || btn.label,
                    payload: btn.id
                }))
            }
        };

        const response = await axios.post(`${this.baseUrl}/${pageId}/messages`, payload, {
            headers: { 'Authorization': `Bearer ${accessToken}` }
        });
        return { success: true, data: response.data };
    }

    /**
     * Send a Generic Template (Card)
     */
    async sendGenericTemplate(accessToken: string, pageId: string, recipientId: string, title: string, imageUrl: string, buttons: any[]) {
        const payload = {
            recipient: { id: recipientId },
            messaging_type: "RESPONSE",
            message: {
                attachment: {
                    type: 'template',
                    payload: {
                        template_type: 'generic',
                        elements: [
                            {
                                title: title,
                                image_url: imageUrl,
                                buttons: buttons.slice(0, 3).map(btn => {
                                    if (btn.url) {
                                        return { type: 'web_url', url: btn.url, title: btn.title || btn.label };
                                    }
                                    return { type: 'postback', title: btn.title || btn.label, payload: btn.id };
                                })
                            }
                        ]
                    }
                }
            }
        };

        const response = await axios.post(`${this.baseUrl}/${pageId}/messages`, payload, {
            headers: { 'Authorization': `Bearer ${accessToken}` }
        });
        return { success: true, data: response.data };
    }

    async getUserProfile(accessToken: string, psid: string) {
        try {
            const response = await axios.get(`${this.baseUrl}/${psid}`, {
                params: {
                    fields: 'first_name,last_name,profile_pic',
                    access_token: accessToken
                }
            });
            return { success: true, data: response.data };
        } catch (error: any) {
            console.error(`[FacebookService] Failed to fetch profile for ${psid}:`, error.response?.data?.error || error.message);
            return { success: false, error: error.message };
        }
    }
}

export const facebookService = new FacebookService();
