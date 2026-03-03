
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
    const tenant = await prisma.tenant.findFirst({
        where: {
            id: '9847302f-33d0-4a8a-b996-46b1387cda2b'
        }
    });

    console.log('--- TENANT SETTINGS ---');
    console.log(JSON.stringify({
        id: tenant.id,
        name: tenant.name,
        instagramPageId: tenant.instagramPageId,
        instagramVerifyToken: tenant.instagramVerifyToken,
        hasAccessToken: !!tenant.instagramAccessToken
    }, null, 2));
}

main()
    .catch(e => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
