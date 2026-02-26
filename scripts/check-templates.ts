
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function run() {
    try {
        const templates = await prisma.messageTemplate.findMany({ take: 5 });
        console.log('--- VARIABLE DETECTION AUDIT ---');

        templates.forEach(t => {
            const content = t.content as any;

            // LOGIC REPLICATED FROM TemplateService.getAll
            let bodyText = '';
            if (Array.isArray(content)) {
                bodyText = content.find(c => c.type === 'BODY')?.text || '';
            } else {
                bodyText = content?.body?.text || '';
            }

            const matches = bodyText.match(/\{\{(\d+)\}\}/g) || [];
            const variables = [...new Set(matches.map((m: string) => m.match(/\d+/)![0]))].sort((a, b) => Number(a) - Number(b));

            console.log(`Template: ${t.name}`);
            console.log(`- Detected Variables: ${JSON.stringify(variables)}`);
        });

    } catch (e: any) {
        console.error('Error:', e.message);
    } finally {
        await prisma.$disconnect();
    }
}
run();
