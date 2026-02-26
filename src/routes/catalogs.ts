import { Router, Response } from 'express';
import {
    createCatalog,
    getCatalogs,
    linkCatalog,
    setDefaultCatalog,
    getCatalogSettings,
    saveCatalogSettings
} from '../controllers/catalogController';
import { resolveTenant, TenantRequest } from '../middlewares/tenantResolver';
import prisma from '../config/database';
import axios from 'axios';

const router = Router();

router.use(resolveTenant);

router.get('/', getCatalogs);
router.get('/settings', getCatalogSettings);
router.post('/settings', saveCatalogSettings);
router.post('/link', linkCatalog);
router.post('/', createCatalog);
router.post('/:id/set-default', setDefaultCatalog);

/** DEBUG: test stored token & businessId — remove after setup */
router.get('/debug-token', async (req: TenantRequest, res: Response) => {
    const tenant = await prisma.tenant.findUnique({ where: { id: req.tenant!.id } });
    const token = (tenant as any)?.catalogToken || tenant?.accessToken;
    const businessId = (tenant as any)?.businessId;
    const wabaId = tenant?.wabaId;

    // Test 1: fetch current user info (confirms token is valid)
    let meInfo: any = null;
    try {
        const r = await axios.get(`https://graph.facebook.com/v19.0/me`, {
            params: { fields: 'id,name' },
            headers: { Authorization: `Bearer ${token}` }
        });
        meInfo = r.data;
    } catch (e: any) {
        meInfo = { error: e.response?.data || e.message };
    }

    // Test 2: fetch WABA → get parent business
    let wabaInfo: any = null;
    try {
        const r = await axios.get(`https://graph.facebook.com/v19.0/${wabaId}`, {
            params: { fields: 'id,name,business' },
            headers: { Authorization: `Bearer ${token}` }
        });
        wabaInfo = r.data;
    } catch (e: any) {
        wabaInfo = { error: e.response?.data || e.message };
    }

    // Test 3: fetch the stored businessId directly
    let businessInfo: any = null;
    if (businessId) {
        try {
            const r = await axios.get(`https://graph.facebook.com/v19.0/${businessId}`, {
                params: { fields: 'id,name' },
                headers: { Authorization: `Bearer ${token}` }
            });
            businessInfo = r.data;
        } catch (e: any) {
            businessInfo = { error: e.response?.data || e.message };
        }
    }

    res.json({
        storedBusinessId: businessId,
        wabaId,
        tokenPrefix: token?.substring(0, 30) + '...',
        hasCatalogToken: !!((tenant as any)?.catalogToken),
        meInfo,
        wabaInfo,
        businessInfo
    });
});

export default router;
