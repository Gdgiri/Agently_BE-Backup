
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function run() {
    try {
        const tenants = await prisma.tenant.findMany();
        for (const t of tenants) {
            console.log(`WABA_ID=${t.wabaId}`);
            console.log(`PHONE_NUMBER_ID=${t.phoneNumberId}`);
        }
    } catch (e: any) {
        console.error(e.message);
    } finally {
        await prisma.$disconnect();
    }
}
run();
