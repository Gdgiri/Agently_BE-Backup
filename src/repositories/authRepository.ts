
import prisma from '../config/database';

export class AuthRepository {
    async findUserByEmail(email: string) {
        return prisma.user.findUnique({
            where: { email },
            include: { role: { include: { permissions: true } }, tenant: true }
        });
    }

    async findUserById(id: string) {
        return prisma.user.findUnique({
            where: { id },
            include: { role: { include: { permissions: true } }, tenant: true }
        });
    }

    async createUser(data: { email: string; password: string; name: string; roleId: string; tenantId: string }) {
        return prisma.user.create({ data });
    }

    async createTenant(data: { name: string }) {
        return prisma.tenant.create({ data });
    }

    async findOrCreateDefaultRole() {
        let role = await prisma.role.findUnique({ where: { name: 'ADMIN' } });
        if (!role) {
            role = await prisma.role.create({ data: { name: 'ADMIN' } });
        }
        return role;
    }
}

export const authRepository = new AuthRepository();
