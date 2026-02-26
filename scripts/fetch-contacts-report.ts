
import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

const prisma = new PrismaClient();

async function main() {
    try {
        const contacts = await prisma.contact.findMany({
            include: {
                tags: {
                    include: {
                        tag: true
                    }
                }
            }
        });

        const tagsReport: Record<string, number> = {};
        const contactSummaries = contacts.map(c => {
            const tagNames = c.tags.map(t => t.tag.name);
            tagNames.forEach(tagName => {
                tagsReport[tagName] = (tagsReport[tagName] || 0) + 1;
            });
            return {
                name: c.name || 'Unknown',
                phoneNumber: c.phoneNumber,
                tags: tagNames
            };
        });

        let markdown = '# Contacts Report by Tags\n\n';
        markdown += '## Tags Distribution\n\n';
        markdown += '| Tag Name | Count |\n';
        markdown += '| :--- | :--- |\n';
        Object.entries(tagsReport).forEach(([tag, count]) => {
            markdown += `| ${tag} | ${count} |\n`;
        });

        markdown += '\n## Contact Details\n\n';
        markdown += '| Name | Phone Number | Tags |\n';
        markdown += '| :--- | :--- | :--- |\n';
        contactSummaries.forEach(c => {
            markdown += `| ${c.name} | ${c.phoneNumber} | ${c.tags.join(', ') || '*No Tags*'} |\n`;
        });

        const outputPath = path.join(__dirname, '..', 'contacts-report.md');
        fs.writeFileSync(outputPath, markdown);
        console.log(`Report generated in ${outputPath}`);

    } catch (error) {
        console.error('Error fetching contacts report:', error);
    } finally {
        await prisma.$disconnect();
    }
}

main();
