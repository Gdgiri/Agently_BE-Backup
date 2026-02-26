
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
async function run() {
    try {
        const c = await prisma.campaign.findFirst();
        console.log('Campaign columns:', Object.keys(c || {}));
        const cr = await prisma.campaignRecipient.findFirst();
        console.log('Recipient columns:', Object.keys(cr || {}));
    } catch (e: any) {
        console.error('Error:', e.message);
    } finally {
        await prisma.$disconnect();
    }
}
run();
