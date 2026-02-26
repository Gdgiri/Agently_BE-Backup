
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function run() {
    try {
        const columns: any = await prisma.$queryRaw`SHOW COLUMNS FROM Campaign`;
        console.log('Campaign Columns:', columns.map((c: any) => c.Field));
    } catch (e: any) {
        console.error('Error:', e.message);
    } finally {
        await prisma.$disconnect();
    }
}
run();
