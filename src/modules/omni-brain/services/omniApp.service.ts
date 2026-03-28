
import axios from 'axios';
import prisma from '../../../config/database';

export class OmniAppService {
    /**
     * 🧠 Action Router: Determine which app to call based on intent
     */
    async triggerAction(tenantId: string, intent: string, data: any) {
        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        if (!tenant) throw new Error('Tenant not found');

        switch (intent) {
            case 'CREATE_APPOINTMENT':
            case 'REDEEM_VOUCHER':
            case 'PACKAGE_SALE':
                return this.callWorkly(tenant, intent, data);
            
            case 'CREATE_ORDER':
            case 'CHECK_STOCK':
                return this.callOrderly(tenant, intent, data);

            default:
                console.warn(`[OmniApp] Unsupported intent: ${intent}`);
                return null;
        }
    }

    private async callWorkly(tenant: any, intent: string, data: any) {
        if (!tenant.worklyUrl || !tenant.worklyApiKey) {
            console.warn(`[OmniApp] Workly not connected for tenant ${tenant.id}`);
            return null;
        }

        try {
            console.log(`[OmniApp] 🚀 Calling Workly: ${intent}`);
            const response = await axios.post(`${tenant.worklyUrl}/api/v1/integrations/agently`, {
                intent,
                ...data
            }, {
                headers: { 'X-API-KEY': tenant.worklyApiKey }
            });
            return response.data;
        } catch (e: any) {
            console.error(`[OmniApp] Workly call failed:`, e.response?.data || e.message);
            return null;
        }
    }

    private async callOrderly(tenant: any, intent: string, data: any) {
        if (!tenant.orderlyUrl || !tenant.orderlyApiKey) {
            console.warn(`[OmniApp] Orderly not connected for tenant ${tenant.id}`);
            return null;
        }

        try {
            console.log(`[OmniApp] 🚀 Calling Orderly: ${intent}`);
            const response = await axios.post(`${tenant.orderlyUrl}/api/v1/integrations/agently`, {
                intent,
                ...data
            }, {
                headers: { 'X-API-KEY': tenant.orderlyApiKey }
            });
            return response.data;
        } catch (e: any) {
            console.error(`[OmniApp] Orderly call failed:`, e.response?.data || e.message);
            return null;
        }
    }
}

export const omniAppService = new OmniAppService();
