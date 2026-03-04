
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
    const tenantId = '9847302f-33d0-4a8a-b996-46b1387cda2b';
    const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId }
    });

    if (tenant) {
        console.log(`PAGE NAME: ${tenant.name}`);
        console.log(`WABA ID: ${tenant.wabaId}`);
        console.log(`PHONE ID: ${tenant.phoneNumberId}`);
        console.log(`WATOKEN: ${tenant.accessToken?.substring(0, 15)}...`);
        console.log(`IG PAGE ID: ${tenant.instagramPageId}`);
        console.log(`IG TOKEN: ${tenant.instagramAccessToken?.substring(0, 15)}...`);
    } else {
        console.log('TENANT NOT FOUND');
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
