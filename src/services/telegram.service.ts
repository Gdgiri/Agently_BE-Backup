
import axios from 'axios';

export class TelegramService {
    private getBaseUrl(token: string) {
        return `https://api.telegram.org/bot${token}`;
    }

    async sendMessage(token: string, chatId: string, text: string, options: any = {}) {
        try {
            const url = `${this.getBaseUrl(token)}/sendMessage`;
            const payload: any = {
                chat_id: chatId,
                text: text,
                parse_mode: 'HTML'
            };

            if (options.buttons) {
                payload.reply_markup = {
                    inline_keyboard: options.buttons.map((btn: any) => [
                        { text: btn.title || btn.label, callback_data: btn.id || btn.value }
                    ])
                };
            }

            const response = await axios.post(url, payload);
            return { success: true, data: response.data.result };
        } catch (error: any) {
            console.error('[TelegramService] Send error:', error.response?.data || error.message);
            return { success: false, error: error.response?.data?.description || error.message };
        }
    }

    async sendPhoto(token: string, chatId: string, photoUrl: string, caption?: string) {
        try {
            const url = `${this.getBaseUrl(token)}/sendPhoto`;
            const response = await axios.post(url, {
                chat_id: chatId,
                photo: photoUrl,
                caption: caption,
                parse_mode: 'HTML'
            });
            return { success: true, data: response.data.result };
        } catch (error: any) {
            console.error('[TelegramService] Photo error:', error.response?.data || error.message);
            return { success: false, error: error.response?.data?.description || error.message };
        }
    }

    async setWebhook(token: string, webhookUrl: string) {
        try {
            const url = `${this.getBaseUrl(token)}/setWebhook`;
            const response = await axios.post(url, { url: webhookUrl });
            return { success: true, data: response.data };
        } catch (error: any) {
            console.error('[TelegramService] SetWebhook error:', error.response?.data || error.message);
            return { success: false, error: error.response?.data?.description || error.message };
        }
    }

    async getMe(token: string) {
        try {
            const url = `${this.getBaseUrl(token)}/getMe`;
            const response = await axios.get(url);
            return { success: true, data: response.data.result };
        } catch (error: any) {
            return { success: false, error: error.message };
        }
    }
}

export const telegramService = new TelegramService();
