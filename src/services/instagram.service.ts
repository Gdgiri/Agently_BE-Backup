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
    /**
     * Send a simple text message or media to an Instagram user
     * @param accessToken - Page Access Token
     * @param instagramPageId - The ID of the Instagram Professional account
     * @param recipientId - The ASID or IGSID of the recipient
     * @param message - Text content
     * @param options - Additional options (mediaUrl, buttons, etc.)
     */
    async sendMessage(accessToken: string, instagramPageId: string, recipientId: string, message: string, options?: any) {
        try {
            const headers = {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            };

            const endpoint = `${this.baseUrl}/${instagramPageId}/messages`;
            console.log(`[InstagramService] SENDING to: ${endpoint}`);
            console.log(`[InstagramService] PageID: ${instagramPageId}, Recipient: ${recipientId}`);

            const mediaUrl = options?.mediaUrl;
            let buttons = options?.buttons;
            const cleanMediaUrl = mediaUrl?.trim();
            const type = options?.type?.toUpperCase();

            // 1. STRICT FALLBACK: Convert interactive types to text if they reach this layer
            if (['INTERACTIVE_BUTTON', 'INTERACTIVE_LIST', 'INTERACTIVE_CTA'].includes(type)) {
                console.log(`[InstagramService] Converting unsupported type ${type} to text fallback`);
                let menu = "";
                if (type === 'INTERACTIVE_BUTTON' && buttons) {
                    buttons.forEach((b: any, i: number) => {
                        menu += `${i + 1} - ${b.title || b.label}\n`;
                    });
                } else if (type === 'INTERACTIVE_LIST' && options.sections) {
                    let count = 1;
                    options.sections.forEach((section: any) => {
                        section.rows?.forEach((row: any) => {
                            menu += `${count++} - ${row.title}\n`;
                        });
                    });
                }

                if (menu) {
                    message = `${message}\n\nReply with:\n${menu}`;
                }
                // Force type to TEXT for the rest of the processing
                options.type = 'TEXT';
                buttons = null; // Prevent secondary triggers
            }

            // 1. Handle Quick Replies (Native Buttons) - ONLY if not explicitly text fallback
            if (options?.type !== 'TEXT' && buttons && buttons.length > 0 && !options.url) {
                return this.sendQuickReplies(accessToken, instagramPageId, recipientId, message, buttons);
            }

            // 2. Handle Generic Template (Cards with image/buttons) - ONLY if not explicitly text fallback
            if (options?.type !== 'TEXT' && cleanMediaUrl && buttons && buttons.length > 0) {
                return this.sendGenericTemplate(accessToken, instagramPageId, recipientId, message, cleanMediaUrl, buttons);
            }

            // 3. Handle Standard Media or Text
            let payload: any = {
                recipient: { id: recipientId },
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

            console.log(`[InstagramService] 🚀 Final POST to: ${endpoint}`);
            console.log(`[InstagramService] Recipient: ${recipientId}, Type: ${options?.type || 'STANDARD'}`);

            const response = await axios.post(endpoint, payload, { headers });

            // If there was media AND text, send text as a follow-up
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

    /**
     * Send native Instagram Quick Replies
     */
    async sendQuickReplies(accessToken: string, instagramPageId: string, recipientId: string, text: string, buttons: any[]) {
        const payload = {
            recipient: { id: recipientId },
            message: {
                text: text,
                quick_replies: buttons.slice(0, 13).map(btn => ({
                    content_type: 'text',
                    title: btn.title || btn.label,
                    payload: btn.id
                }))
            }
        };

        const response = await axios.post(`${this.baseUrl}/${instagramPageId}/messages`, payload, {
            headers: { 'Authorization': `Bearer ${accessToken}` }
        });
        return { success: true, data: response.data };
    }

    /**
     * Send a Generic Template (Card)
     */
    async sendGenericTemplate(accessToken: string, instagramPageId: string, recipientId: string, title: string, imageUrl: string, buttons: any[]) {
        const payload = {
            recipient: { id: recipientId },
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

        const response = await axios.post(`${this.baseUrl}/${instagramPageId}/messages`, payload, {
            headers: { 'Authorization': `Bearer ${accessToken}` }
        });
        return { success: true, data: response.data };
    }

    async getUserProfile(accessToken: string, instagramUserId: string) {
        try {
            const response = await axios.get(`${this.baseUrl}/${instagramUserId}`, {
                params: {
                    fields: 'name,username,profile_pic',
                    access_token: accessToken
                }
            });
            return { success: true, data: response.data };
        } catch (error: any) {
            console.error(`[InstagramService] Failed to fetch profile for ${instagramUserId}:`, error.response?.data?.error || error.message);
            return { success: false, error: error.message };
        }
    }

    delay(ms: number) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

export const instagramService = new InstagramService();
