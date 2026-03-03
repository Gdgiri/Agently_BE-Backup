
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
    const tenantId = '9847302f-33d0-4a8a-b996-46b1387cda2b';
    const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { instagramAccessToken: true }
    });

    if (tenant && tenant.instagramAccessToken) {
        console.log(`CURRENT TOKEN START: ${tenant.instagramAccessToken.substring(0, 15)}`);
    } else {
        console.log('TOKEN IS NULL OR EMPTY');
    }
}

main()
    .catch(e => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
