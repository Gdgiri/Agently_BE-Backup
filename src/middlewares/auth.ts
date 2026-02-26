
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { jwtConfig } from '../config';
import { TenantRequest } from './tenantResolver';

export const authenticate = (req: TenantRequest, res: Response, next: NextFunction) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader?.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'No token provided' });
        }

        const token = authHeader.split(' ')[1];
        const decoded = jwt.verify(token, jwtConfig.secret) as any;
        req.user = decoded;
        return next();
    } catch (error) {
        return res.status(401).json({ error: 'Invalid or expired token' });
    }
};

export const authorize = (...requiredPermissions: string[]) => {
    return (req: TenantRequest, res: Response, next: NextFunction) => {
        if (!req.user) {
            return res.status(401).json({ error: 'Not authenticated' });
        }

        // If no specific permissions required, just check authentication
        if (requiredPermissions.length === 0) return next();

        const userPermissions: string[] = req.user.permissions || [];
        const hasPermission = requiredPermissions.every(p => userPermissions.includes(p));

        if (!hasPermission) {
            return res.status(403).json({ error: 'Insufficient permissions' });
        }

        return next();
    };
};
