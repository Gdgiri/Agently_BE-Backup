
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
    const sessions = await prisma.flowExecution.findMany({
        where: { status: 'RUNNING' },
        include: {
            flow: {
                select: { name: true, channel: true }
            }
        }
    });

    console.log('--- ACTIVE SESSIONS DUMP ---');
    sessions.forEach(s => {
        console.log(`ID: ${s.id}`);
        console.log(`Flow: ${s.flow.name} (${s.flow.channel})`);
        console.log(`Contact ID: ${s.contactId}`);
        console.log(`Current State: ${JSON.stringify(s.currentState || {})}`);
        console.log('------------------');
    });
}

main().catch(console.error).finally(() => prisma.$disconnect());
