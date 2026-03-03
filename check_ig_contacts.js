
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
    const contacts = await prisma.contact.findMany({
        where: {
            NOT: {
                instagramId: null
            }
        }
    });

    console.log('--- INSTAGRAM CONTACTS ---');
    console.log(JSON.stringify(contacts, null, 2));

    const tenants = await prisma.tenant.findMany({
        select: {
            id: true,
            name: true,
            instagramPageId: true,
            instagramAccessToken: true
        }
    });

    const tenantsSimplified = tenants.map(t => ({
        ...t,
        instagramAccessToken: t.instagramAccessToken ? 'SET' : 'NOT SET'
    }));

    console.log('--- TENANTS ---');
    console.log(JSON.stringify(tenantsSimplified, null, 2));
}

main()
    .catch(e => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
