
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function run() {
    try {
        const keys = await prisma.apiKey.findMany({
            include: { tenant: true }
        });
        console.log('--- SYSTEM API KEYS ---');
        keys.forEach(k => {
            console.log(`Name: ${k.name}`);
            console.log(`Key: ${k.key}`);
            console.log(`Tenant: ${k.tenant.name}`);
            console.log(`Status: ${k.status}`);
            console.log('---');
        });
    } catch (e: any) {
        console.error('Error:', e.message);
    } finally {
        await prisma.$disconnect();
    }
}
run();
