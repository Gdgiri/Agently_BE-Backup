
import { PrismaClient } from '@prisma/client';
import fs from 'fs';
const prisma = new PrismaClient();

async function run() {
    try {
        const tenantId = '9847302f-33d0-4a8a-b996-46b1387cda2b';
        const templates = await prisma.messageTemplate.findMany({
            where: { tenantId }
        });

        let out = '--- TEMPLATES FOR TENANT ---\n';
        templates.forEach(t => {
            out += `[TEMPLATE] Name: "${t.name}" | Status: "${t.status}" | Lang: "${t.language}"\n`;
        });

        fs.writeFileSync('templates_list.txt', out);
        console.log('Done writing to templates_list.txt');
    } catch (e: any) {
        console.error(e.message);
    } finally {
        await prisma.$disconnect();
    }
}
run();
