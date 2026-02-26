import { Response } from 'express';
import { CatalogService } from '../services/catalogService';
import { TenantRequest } from '../middlewares/tenantResolver';
import prisma from '../config/database';

const catalogService = new CatalogService();

/** GET /api/v1/catalogs - list all catalogs */
export const getCatalogs = async (req: TenantRequest, res: Response) => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(401).json({ success: false, message: 'Unauthorized' });

        const catalogs = await catalogService.getCatalogs(tenantId);
        res.json({ success: true, data: catalogs });
    } catch (error: any) {
        console.error('[CatalogController] getCatalogs error:', error.message);
        res.status(500).json({ success: false, message: error.message });
    }
};

/** GET /api/v1/catalogs/settings - get catalog integration settings */
export const getCatalogSettings = async (req: TenantRequest, res: Response) => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(401).json({ success: false, message: 'Unauthorized' });

        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        res.json({
            success: true,
            settings: {
                businessId: (tenant as any)?.businessId || '',
                hasCatalogToken: !!((tenant as any)?.catalogToken),
            }
        });
    } catch (error: any) {
        res.status(500).json({ success: false, message: error.message });
    }
};

/** POST /api/v1/catalogs/settings - save catalog integration settings (one-time setup) */
export const saveCatalogSettings = async (req: TenantRequest, res: Response) => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(401).json({ success: false, message: 'Unauthorized' });

        const { businessId, catalogToken } = req.body;

        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
        if (!tenant) return res.status(404).json({ success: false, message: 'Tenant not found' });

        const updateData: any = {};
        if (catalogToken) updateData.catalogToken = catalogToken;
        if (businessId) updateData.businessId = businessId;

        // Auto-fetch Business Manager ID using the new token if not manually provided
        if (catalogToken && !businessId && tenant.wabaId) {
            try {
                const { MetaService } = require('../integrations/MetaService');
                const ms = new MetaService(catalogToken, tenant.phoneNumberId || '');
                const fetchedId = await ms.getBusinessId(tenant.wabaId);
                if (fetchedId) {
                    updateData.businessId = fetchedId;
                    console.log(`[CatalogSettings] Auto-resolved businessId: ${fetchedId}`);
                }
            } catch (e: any) {
                console.warn(`[CatalogSettings] Could not auto-resolve businessId:`, e.message);
            }
        }

        await prisma.tenant.update({ where: { id: tenantId }, data: updateData });
        res.json({ success: true, message: 'Settings saved', businessId: updateData.businessId || null });
    } catch (error: any) {
        console.error('[CatalogController] saveCatalogSettings error:', error.message);
        res.status(500).json({ success: false, message: error.message });
    }
};

/** POST /api/v1/catalogs/link - link existing Meta catalog by ID */
export const linkCatalog = async (req: TenantRequest, res: Response) => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(401).json({ success: false, message: 'Unauthorized' });

        const { name, metaCatalogId } = req.body;
        if (!name || !metaCatalogId) {
            return res.status(400).json({ success: false, message: 'Catalog name and Meta Catalog ID are required' });
        }

        const catalog = await catalogService.linkCatalog(tenantId, name, metaCatalogId);
        res.status(201).json({
            success: true,
            catalog: { id: catalog.id, metaId: catalog.metaId, name: catalog.name, isDefault: catalog.isDefault }
        });
    } catch (error: any) {
        console.error('[CatalogController] linkCatalog error:', error.message);
        res.status(500).json({ success: false, message: error.message });
    }
};

/** POST /api/v1/catalogs - create new catalog on Meta (requires catalogToken with catalog_management scope) */
export const createCatalog = async (req: TenantRequest, res: Response) => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(401).json({ success: false, message: 'Unauthorized' });

        const { name, businessId } = req.body;
        if (!name) {
            return res.status(400).json({ success: false, message: 'Catalog name is required' });
        }

        const catalog = await catalogService.createCatalog(tenantId, name, businessId);
        res.status(201).json({
            success: true,
            catalog: { id: catalog.id, metaId: catalog.metaId, name: catalog.name, isDefault: catalog.isDefault }
        });
    } catch (error: any) {
        console.error('[CatalogController] createCatalog error:', error.message);
        res.status(500).json({ success: false, message: error.message });
    }
};

/** POST /api/v1/catalogs/:id/set-default */
export const setDefaultCatalog = async (req: TenantRequest, res: Response) => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(401).json({ success: false, message: 'Unauthorized' });

        const { id } = req.params;
        const catalog = await catalogService.setDefault(tenantId, id);
        res.json({ success: true, catalog });
    } catch (error: any) {
        console.error('[CatalogController] setDefault error:', error.message);
        res.status(500).json({ success: false, message: error.message });
    }
};
