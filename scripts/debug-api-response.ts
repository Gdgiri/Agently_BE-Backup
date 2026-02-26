
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function run() {
    try {
        const templates = await prisma.messageTemplate.findMany();
        const results = templates.map(t => {
            const content = t.content as any;

            let bodyText = '';
            if (Array.isArray(content)) {
                bodyText = content.find(c => c.type === 'BODY')?.text || '';
            } else {
                bodyText = content?.body?.text || '';
            }

            const matches = bodyText.match(/\{\{(\d+)\}\}/g) || [];
            const variables = [...new Set(matches.map((m: string) => m.match(/\d+/)![0]))].sort((a, b) => Number(a) - Number(b));

            return {
                id: t.id,
                name: t.name,
                variables
            };
        });

        console.log(JSON.stringify(results.slice(0, 3), null, 2));

    } catch (e: any) {
        console.error('Error:', e.message);
    } finally {
        await prisma.$disconnect();
    }
}
run();
