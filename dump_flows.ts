
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
    const flows = await (prisma as any).flow.findMany({
        include: {
            nodes: true,
            _count: {
                select: { executions: true }
            }
        }
    });

    console.log('--- FLOWS DUMP ---');
    (flows as any[]).forEach(f => {
        console.log(`ID: ${f.id}`);
        console.log(`Name: ${f.name}`);
        console.log(`Channel: ${f.channel}`);
        console.log(`Enabled: ${f.isEnabled}`);
        console.log(`Trigger: ${f.triggerType}`);
        const triggerNode = (f.nodes as any[])?.find(n => n.data?.type === 'trigger');
        console.log(`Keyword Data: ${JSON.stringify(triggerNode?.data || {})}`);
        console.log('------------------');
    });
}

main().catch(console.error).finally(() => prisma.$disconnect());
