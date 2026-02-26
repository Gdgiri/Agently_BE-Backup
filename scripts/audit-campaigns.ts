
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function check() {
    try {
        const campaign = await prisma.campaign.findFirst({
            orderBy: { createdAt: 'desc' },
            include: { recipients: { where: { status: 'FAILED' }, take: 1 } }
        });

        console.log('Last Campaign ID:', campaign?.id);
        console.log('Template Params:', campaign?.templateParams);
        console.log('Error Message:', campaign?.recipients[0]?.errorMessage);

        const templates = await prisma.messageTemplate.findMany({ take: 5 });
        console.log('Templates Content Sample:', JSON.stringify(templates[0]?.content, null, 2));

    } catch (e) {
        console.error(e);
    } finally {
        await prisma.$disconnect();
    }
}

check();
