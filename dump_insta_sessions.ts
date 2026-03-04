
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
    const sessions = await prisma.flowExecution.findMany({
        where: {
            status: 'RUNNING',
            channel: 'INSTAGRAM'
        },
        include: {
            flow: {
                select: { name: true, channel: true }
            }
        }
    });

    console.log('--- ACTIVE INSTAGRAM SESSIONS ---');
    sessions.forEach(s => {
        console.log(`ID: ${s.id}`);
        console.log(`Flow: ${s.flow.name}`);
        console.log(`Contact ID: ${s.contactId}`);
        console.log(`State: ${JSON.stringify(s.currentState || {})}`);
        console.log('------------------');
    });
    console.log(`Total active Instagram sessions: ${sessions.length}`);
}

main().catch(console.error).finally(() => prisma.$disconnect());
