
import { Request, Response, NextFunction } from 'express';
import { authService } from '../services/authService';

export class AuthController {
    async login(req: Request, res: Response, next: NextFunction) {
        try {
            const { email, password } = req.body;
            const result = await authService.login(email, password);
            console.log('[Auth] Login Success. Token:', (result as any).token);
            res.json({ success: true, data: result });
        } catch (error) {
            next(error);
        }
    }

    async firebaseLogin(req: Request, res: Response, next: NextFunction) {
        try {
            const { idToken } = req.body;
            const result = await authService.loginWithFirebase(idToken);
            console.log('[Auth] Firebase Login Success. Token:', (result as any).token);
            res.json({ success: true, data: result });
        } catch (error) {
            next(error);
        }
    }

    async register(req: Request, res: Response, next: NextFunction) {
        try {
            const { email, password, name, tenantName } = req.body;
            const result = await authService.register(email, password, name, tenantName);
            res.status(201).json({ success: true, data: result });
        } catch (error) {
            next(error);
        }
    }

    async refreshToken(req: Request, res: Response, next: NextFunction) {
        try {
            const { refreshToken } = req.body;
            const result = await authService.refreshToken(refreshToken);
            res.json({ success: true, data: result });
        } catch (error) {
            next(error);
        }
    }

    async getMyTenants(req: any, res: Response, next: NextFunction) {
        try {
            // resolveTenant middleware puts user in req.user
            const result = await authService.getMyTenants(req.user.userId);
            res.json({ success: true, data: result });
        } catch (error) {
            next(error);
        }
    }
}

export const authController = new AuthController();
