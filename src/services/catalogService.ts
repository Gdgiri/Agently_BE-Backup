import prisma from '../config/database';
import { MetaService } from '../integrations/MetaService';

export class CatalogService {

    /**
     * Link an existing Meta catalog by its ID (no Meta API call to create, just saves locally).
     */
    async linkCatalog(tenantId: string, name: string, metaCatalogId: string) {
        console.log(`[CatalogLink] Linking catalog "${name}" (MetaID: ${metaCatalogId}) for Tenant: ${tenantId}`);

        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        if (!tenant) throw new Error('Tenant not found');

        // Check for duplicate
        // @ts-ignore
        const existing = await prisma.catalog.findFirst({ where: { metaId: metaCatalogId, tenantId } });
        if (existing) throw new Error('This catalog ID is already linked to your account');

        // @ts-ignore
        const catalog = await prisma.catalog.create({
            data: { name, metaId: metaCatalogId, tenantId, isDefault: false }
        });

        // Update legacy Tenant.catalogueIds for backward compatibility
        const rawIds = tenant.catalogueIds;
        const currentIds: string[] = rawIds
            ? (Array.isArray(rawIds) ? rawIds as string[] : (typeof rawIds === 'string' ? JSON.parse(rawIds) : []))
            : [];

        if (!currentIds.includes(metaCatalogId)) {
            currentIds.push(metaCatalogId);
            await prisma.tenant.update({
                where: { id: tenantId },
                data: { catalogueIds: currentIds }
            });
        }

        return catalog;
    }

    /**
     * Create a new catalog on Meta and save locally.
     * Uses tenant.catalogToken (catalog_management scope) for the Meta API call.
     * @param businessIdOverride - Optional: manually supplied Business Manager ID
     */
    async createCatalog(tenantId: string, name: string, businessIdOverride?: string) {
        console.log(`[CatalogCreate] Creating catalog "${name}" for Tenant: ${tenantId}`);

        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        if (!tenant) throw new Error('Tenant not found');

        // Use dedicated catalog token if available, otherwise fall back to WhatsApp token
        const tokenToUse = (tenant as any).catalogToken || tenant.accessToken;
        if (!tokenToUse) throw new Error('No access token configured for this tenant');
        if (!tenant.wabaId) throw new Error('WABA ID not configured for this tenant');

        const hasDedicatedToken = !!(tenant as any).catalogToken;
        if (!hasDedicatedToken) {
            console.warn(`[CatalogCreate] WARNING: catalogToken not set. Using WhatsApp token — may lack permissions.`);
        }

        const metaService = new MetaService(tokenToUse, tenant.phoneNumberId || '');

        let businessId: string | null = businessIdOverride || null;

        // When we have a dedicated catalogToken, ALWAYS re-fetch the business ID from Meta
        // to avoid using a stale/wrong cached value
        if (!businessId) {
            console.log(`[CatalogCreate] Fetching fresh businessId from Meta for WABA: ${tenant.wabaId}`);
            businessId = await metaService.getBusinessId(tenant.wabaId);

            if (businessId) {
                // Save the correct business ID
                await prisma.tenant.update({
                    where: { id: tenantId },
                    data: { businessId } as any
                });
                console.log(`[CatalogCreate] Fresh businessId resolved and saved: ${businessId}`);
            } else {
                // If live fetch failed, fall back to cached (last resort)
                const cached = (tenant as any).businessId;
                if (cached) {
                    businessId = cached;
                    console.warn(`[CatalogCreate] Live fetch failed. Using cached businessId: ${cached}`);
                }
            }
        }

        if (!businessId) {
            throw new Error(
                'Could not resolve your Facebook Business Manager ID. ' +
                'Make sure your token has "business_management" permission and your WhatsApp Business Account is linked to a Business Portfolio.'
            );
        }

        console.log(`[CatalogCreate] Calling Meta API: POST /${businessId}/product_catalogs with name="${name}"`);

        try {
            const metaResponse = await metaService.createCatalog(businessId, name);
            console.log(`[CatalogCreate] ✅ Meta Response:`, JSON.stringify(metaResponse));

            const metaCatalogId = metaResponse.id;
            if (!metaCatalogId) throw new Error('Meta API succeeded but no Catalog ID returned');

            return this.linkCatalog(tenantId, name, metaCatalogId);
        } catch (error: any) {
            const msg = error.response?.data?.error?.message || error.message;
            console.error(`[CatalogCreate] ❌ Error:`, msg);
            throw new Error(msg);
        }
    }

    async getCatalogs(tenantId: string) {
        try {
            // @ts-ignore
            const dbCatalogs = await prisma.catalog.findMany({ where: { tenantId } });

            if (dbCatalogs.length > 0) return dbCatalogs;

            // Fallback: legacy Tenant.catalogueIds
            const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
            if (tenant?.catalogueIds) {
                const ids = Array.isArray(tenant.catalogueIds)
                    ? tenant.catalogueIds as string[]
                    : (typeof tenant.catalogueIds === 'string' ? JSON.parse(tenant.catalogueIds) : []);

                return ids.map((id: string) => ({
                    id: `legacy-${id}`,
                    metaId: id,
                    name: `Legacy Catalog (${id})`,
                    tenantId,
                    isDefault: false
                }));
            }

            return [];
        } catch (error: any) {
            console.error(`[CatalogGet] Error:`, error.message);
            return [];
        }
    }

    async setDefault(tenantId: string, catalogId: string) {
        // @ts-ignore
        await prisma.catalog.updateMany({ where: { tenantId }, data: { isDefault: false } });
        // @ts-ignore
        return prisma.catalog.update({ where: { id: catalogId }, data: { isDefault: true } });
    }
}
