
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
    const templates = await prisma.messageTemplate.findMany();
    console.log('--- ALL TEMPLATES ---');
    templates.forEach(t => {
        console.log(`Name: ${t.name}`);
        console.log(`Status: ${t.status}`);
        console.log(`Content: ${JSON.stringify(t.content, null, 2)}`);
        console.log('-------------------');
    });
}

main().catch(console.error).finally(() => prisma.$disconnect());
