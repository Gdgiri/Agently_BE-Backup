
import { Request, Response, NextFunction } from 'express';
import { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { jwtConfig } from '../config';
import prisma from '../config/database';

export interface TenantRequest extends Request {
    tenant?: {
        id: string;
        name: string;
        wabaId?: string | null;
        [key: string]: any;
    };
    user?: any;
}

export const resolveTenant = async (req: TenantRequest, res: Response, next: NextFunction) => {
    try {
        // 1. Resolve via API Key (Headers: x-api-key OR Authorization: Bearer wa_live_...)
        let apiKey = req.headers['x-api-key'] as string;
        const authHeader = req.headers.authorization;

        if (!apiKey && authHeader?.includes('wa_live_')) {
            apiKey = authHeader.split(' ')[1];
        }

        if (apiKey) {
            const keyRecord = await prisma.apiKey.findUnique({
                where: { key: apiKey },
                include: { tenant: true }
            });
            if (keyRecord && keyRecord.status === 'ACTIVE') {
                req.tenant = {
                    id: keyRecord.tenant.id,
                    name: keyRecord.tenant.name,
                    wabaId: keyRecord.tenant.wabaId,
                    phoneNumberId: keyRecord.tenant.phoneNumberId,
                    accessToken: keyRecord.tenant.accessToken
                };
                return next();
            }
        }

        // 2. Resolve via JWT (for dashboard/admin users)
        if (authHeader?.startsWith('Bearer ') && !authHeader.includes('wa_live_')) {
            const token = authHeader.split(' ')[1];

            try {
                const decoded = jwt.verify(token, jwtConfig.secret) as any;
                if (decoded.tenantId) {
                    const tenant = await prisma.tenant.findUnique({ where: { id: decoded.tenantId } });
                    if (tenant) {
                        req.tenant = tenant;
                        req.user = decoded;
                        return next();
                    }
                }
            } catch (jwtErr: any) {
                // If it's a Malformed JWT Error, but we might have intended it as an API key or it's just invalid
                console.log(`[resolveTenant] JWT verification failed (might be invalid token):`, jwtErr.message);
            }
        }

        return res.status(401).json({ error: 'Tenant context could not be resolved. Provide valid API Key or Token.' });
    } catch (error) {
        console.error('Auth context resolution failed:', error);
        return res.status(401).json({ error: 'Auth context resolution failed' });
    }
};
