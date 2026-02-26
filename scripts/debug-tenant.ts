
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function run() {
    try {
        const tenantId = '9847302f-33d0-4a8a-b996-46b1387cda2b';
        const t = await prisma.tenant.findUnique({ where: { id: tenantId } });
        console.log(`Tenant: ${t?.name}`);
        console.log(`WABA: ${t?.wabaId}`);
        console.log(`Phone: ${t?.phoneNumberId}`);
        console.log(`Token Prefix: ${t?.accessToken?.substring(0, 10)}...`);
    } catch (e: any) {
        console.error(e.message);
    } finally {
        await prisma.$disconnect();
    }
}
run();
