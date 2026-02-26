
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { jwtConfig } from '../config';
import { firebaseAdmin } from '../config/firebase';
import crypto from 'crypto';
import { authRepository } from '../repositories/authRepository';
import { AppError } from '../middlewares/errorHandler';

export class AuthService {
    async login(email: string, password: string) {
        const user = await authRepository.findUserByEmail(email);
        if (!user) throw new AppError('Invalid credentials', 401);

        const isValid = await bcrypt.compare(password, user.password);
        if (!isValid) throw new AppError('Invalid credentials', 401);

        const permissions = user.role.permissions.map(p => p.action);

        const token = jwt.sign(
            { userId: user.id, tenantId: user.tenantId, role: user.role.name, permissions },
            jwtConfig.secret,
            { expiresIn: jwtConfig.expiresIn as any }
        );

        const refreshToken = jwt.sign(
            { userId: user.id, tenantId: user.tenantId },
            jwtConfig.secret,
            { expiresIn: jwtConfig.refreshExpiresIn as any }
        );

        return {
            token,
            refreshToken,
            user: { id: user.id, name: user.name, email: user.email, role: user.role.name, tenantId: user.tenantId },
        };
    }

    async loginWithFirebase(idToken: string) {
        if (!firebaseAdmin.apps.length) {
            throw new AppError('Firebase not configured', 500);
        }

        let decodedToken;
        try {
            decodedToken = await firebaseAdmin.auth().verifyIdToken(idToken);
        } catch (error) {
            throw new AppError('Invalid Firebase ID token', 401);
        }

        const { email, name, uid } = decodedToken;

        if (!email) {
            throw new AppError('Firebase account must have an email', 400);
        }

        let user = await authRepository.findUserByEmail(email);

        if (!user) {
            const randomPassword = crypto.randomBytes(16).toString('hex');
            const hashedPassword = await bcrypt.hash(randomPassword, 12);

            const tenantName = `${name || 'User'}'s Organization`;
            const tenant = await authRepository.createTenant({ name: tenantName });
            const role = await authRepository.findOrCreateDefaultRole();

            const newUser = await authRepository.createUser({
                email,
                password: hashedPassword,
                name: name || 'User',
                roleId: role.id,
                tenantId: tenant.id,
            });

            user = await authRepository.findUserById(newUser.id);
        }

        if (!user) throw new AppError('User creation failed', 500);

        const permissions = user.role.permissions ? user.role.permissions.map((p: any) => p.action) : [];

        const token = jwt.sign(
            { userId: user.id, tenantId: user.tenantId, role: user.role.name, permissions },
            jwtConfig.secret,
            { expiresIn: jwtConfig.expiresIn as any }
        );

        const refreshToken = jwt.sign(
            { userId: user.id, tenantId: user.tenantId },
            jwtConfig.secret,
            { expiresIn: jwtConfig.refreshExpiresIn as any }
        );

        return {
            token,
            refreshToken,
            user: { id: user.id, name: user.name, email: user.email, role: user.role.name, tenantId: user.tenantId },
        };
    }

    async register(email: string, password: string, name: string, tenantName: string) {
        const existing = await authRepository.findUserByEmail(email);
        if (existing) throw new AppError('Email already registered', 409);

        const hashedPassword = await bcrypt.hash(password, 12);
        const tenant = await authRepository.createTenant({ name: tenantName });
        const role = await authRepository.findOrCreateDefaultRole();

        const user = await authRepository.createUser({
            email,
            password: hashedPassword,
            name,
            roleId: role.id,
            tenantId: tenant.id,
        });

        return { userId: user.id, tenantId: tenant.id };
    }

    async refreshToken(token: string) {
        try {
            const decoded = jwt.verify(token, jwtConfig.secret) as any;
            const user = await authRepository.findUserById(decoded.userId);
            if (!user) throw new AppError('User not found', 404);

            const newToken = jwt.sign(
                { userId: user.id, tenantId: user.tenantId, role: user.role.name },
                jwtConfig.secret,
                { expiresIn: jwtConfig.expiresIn as any }
            );

            return { token: newToken };
        } catch (err) {
            throw new AppError('Invalid refresh token', 401);
        }
    }

    async getMyTenants(userId: string) {
        const user = await authRepository.findUserById(userId);
        if (!user) throw new AppError('User not found', 404);

        // In this architecture, a user has one primary tenant on the model, 
        // but we could extend this to a many-to-many. For now, return the primary.
        return [user.tenant];
    }
}

export const authService = new AuthService();
