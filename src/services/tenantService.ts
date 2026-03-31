
import prisma from '../config/database';
import axios from 'axios';
import { apiKeyRepository } from '../repositories/apiKeyRepository';

export class TenantService {
    async testConnection(tenantId: string) {
        const tenant = await prisma.tenant.findUnique({
            where: { id: tenantId },
            select: { phoneNumberId: true, accessToken: true }
        });

        if (!tenant || !tenant.phoneNumberId || !tenant.accessToken) {
            throw new Error('WhatsApp credentials (Phone Number ID and Access Token) are missing. Please configure them first.');
        }

        try {
            const response = await axios.get(`https://graph.facebook.com/v17.0/${tenant.phoneNumberId}`, {
                headers: {
                    'Authorization': `Bearer ${tenant.accessToken}`
                }
            });

            if (response.status === 200) {
                return { success: true, message: 'Connection successful', data: response.data };
            } else {
                return { success: false, message: 'Unexpected response from Meta' };
            }
        } catch (error: any) {
            console.error('WhatsApp connection test failed:', error.response?.data || error.message);
            throw new Error(error.response?.data?.error?.message || 'Failed to connect to WhatsApp API');
        }
    }
    async updateSettings(tenantId: string, data: {
        name?: string;
        wabaId?: string | null;
        phoneNumberId?: string | null;
        accessToken?: string | null;
        verifyToken?: string | null;
        instagramPageId?: string | null;
        instagramBusinessId?: string | null;
        instagramAccessToken?: string | null;
        instagramVerifyToken?: string | null;
        country?: string;
        currency?: string;
        catalogueIds?: any;
        geminiApiKey?: string | null;
        geminiModel?: string | null;
        facebookPageId?: string | null;
        facebookAccessToken?: string | null;
        facebookVerifyToken?: string | null;
        telegramBotToken?: string | null;
        telegramBotUsername?: string | null;
        emailAddress?: string | null;
        emailImapHost?: string | null;
        emailImapPort?: number | null;
        emailSmtpHost?: string | null;
        emailSmtpPort?: number | null;
        emailUser?: string | null;
        emailPassword?: string | null;
        worklyUrl?: string | null;
        worklyApiKey?: string | null;
        orderlyUrl?: string | null;
        orderlyApiKey?: string | null;
        requiresBookingAdvance?: boolean;
        bookingAdvanceAmount?: number | null;
        requiresOrderAdvance?: boolean;
        orderAdvanceAmount?: number | null;
        paymentInstructions?: string | null;
        razorpayEnabled?: boolean;
        razorpayKeyId?: string | null;
        razorpayKeySecret?: string | null;
        stripeEnabled?: boolean;
        stripeSecretKey?: string | null;
        stripeWebhookSecret?: string | null;
    }) {
        // Build update payload with only provided fields
        const updateData: any = {};

        if (data.name !== undefined && data.name !== '') updateData.name = data.name;
        if (data.wabaId !== undefined) updateData.wabaId = data.wabaId || null; // empty string -> null for @unique
        if (data.phoneNumberId !== undefined) updateData.phoneNumberId = data.phoneNumberId || null;
        if (data.accessToken !== undefined) updateData.accessToken = data.accessToken || null;
        if (data.verifyToken !== undefined) updateData.verifyToken = data.verifyToken || null;
        if (data.instagramPageId !== undefined) updateData.instagramPageId = data.instagramPageId || null;
        if (data.instagramBusinessId !== undefined) updateData.instagramBusinessId = data.instagramBusinessId || null;
        if (data.instagramAccessToken !== undefined) updateData.instagramAccessToken = data.instagramAccessToken || null;
        if (data.instagramVerifyToken !== undefined) updateData.instagramVerifyToken = data.instagramVerifyToken || null;
        if (data.country !== undefined) updateData.country = data.country;
        if (data.currency !== undefined) updateData.currency = data.currency;
        if (data.catalogueIds !== undefined) updateData.catalogueIds = data.catalogueIds;
        if (data.geminiApiKey !== undefined) updateData.geminiApiKey = data.geminiApiKey || null;
        if (data.geminiModel !== undefined) updateData.geminiModel = data.geminiModel || null;
        if (data.facebookPageId !== undefined) updateData.facebookPageId = data.facebookPageId || null;
        if (data.facebookAccessToken !== undefined) updateData.facebookAccessToken = data.facebookAccessToken || null;
        if (data.facebookVerifyToken !== undefined) updateData.facebookVerifyToken = data.facebookVerifyToken || null;
        if (data.telegramBotToken !== undefined) updateData.telegramBotToken = data.telegramBotToken || null;
        if (data.telegramBotUsername !== undefined) updateData.telegramBotUsername = data.telegramBotUsername || null;
        if (data.emailAddress !== undefined) updateData.emailAddress = data.emailAddress;
        if (data.emailImapHost !== undefined) updateData.emailImapHost = data.emailImapHost;
        if (data.emailImapPort !== undefined) updateData.emailImapPort = data.emailImapPort;
        if (data.emailSmtpHost !== undefined) updateData.emailSmtpHost = data.emailSmtpHost;
        if (data.emailSmtpPort !== undefined) updateData.emailSmtpPort = data.emailSmtpPort;
        if (data.emailUser !== undefined) updateData.emailUser = data.emailUser;
        if (data.emailPassword !== undefined) updateData.emailPassword = data.emailPassword;

        // 🧠 Dynamic Omni-Brain Mappings (Senior Implementation)
        if (data.worklyUrl !== undefined) updateData.worklyUrl = data.worklyUrl;
        if (data.worklyApiKey !== undefined) updateData.worklyApiKey = data.worklyApiKey;
        if (data.orderlyUrl !== undefined) updateData.orderlyUrl = data.orderlyUrl;
        if (data.orderlyApiKey !== undefined) updateData.orderlyApiKey = data.orderlyApiKey;
        if (data.requiresBookingAdvance !== undefined) updateData.requiresBookingAdvance = data.requiresBookingAdvance;
        if (data.bookingAdvanceAmount !== undefined) updateData.bookingAdvanceAmount = data.bookingAdvanceAmount;
        if (data.requiresOrderAdvance !== undefined) updateData.requiresOrderAdvance = data.requiresOrderAdvance;
        if (data.orderAdvanceAmount !== undefined) updateData.orderAdvanceAmount = data.orderAdvanceAmount;
        if (data.paymentInstructions !== undefined) updateData.paymentInstructions = data.paymentInstructions;
        
        // 💳 Payment Provider Settings
        if (data.razorpayEnabled !== undefined) updateData.razorpayEnabled = data.razorpayEnabled;
        if (data.razorpayKeyId !== undefined) updateData.razorpayKeyId = data.razorpayKeyId;
        if (data.razorpayKeySecret !== undefined) updateData.razorpayKeySecret = data.razorpayKeySecret;
        if (data.stripeEnabled !== undefined) updateData.stripeEnabled = data.stripeEnabled;
        if (data.stripeSecretKey !== undefined) updateData.stripeSecretKey = data.stripeSecretKey;
        if (data.stripeWebhookSecret !== undefined) updateData.stripeWebhookSecret = data.stripeWebhookSecret;

        console.log('[TenantService] Updating tenant', tenantId, 'with:', JSON.stringify(updateData));

        // Use dynamic casting to bypass Prisma's temporary type synchronization issues
        return await (prisma.tenant as any).update({
            where: { id: tenantId },
            data: updateData
        });
    }


    async generateApiKey(tenantId: string, name?: string) {
        return await apiKeyRepository.create(tenantId, name);
    }

    async getApiKeys(tenantId: string) {
        return await apiKeyRepository.findByTenant(tenantId);
    }

    async revokeApiKey(id: string) {
        return await apiKeyRepository.updateStatus(id, 'REVOKED');
    }

    async getTenant(tenantId: string) {
        return await prisma.tenant.findUnique({
            where: { id: tenantId }
        });
    }
}

export const tenantService = new TenantService();
