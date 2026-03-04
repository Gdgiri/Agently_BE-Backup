
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function fix() {
    const tenantId = '9847302f-33d0-4a8a-b996-46b1387cda2b';
    const correctPageId = '569955036192255';

    const updated = await prisma.tenant.update({
        where: { id: tenantId },
        data: { instagramPageId: correctPageId }
    });

    console.log(`Successfully updated Tenant ${tenantId} to use FB Page ID: ${updated.instagramPageId}`);
}

fix().finally(() => prisma.$disconnect());
