
const { PrismaClient } = require('@prisma/client');
const axios = require('axios');
const prisma = new PrismaClient();

async function main() {
    const tenantId = '9847302f-33d0-4a8a-b996-46b1387cda2b';
    const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId }
    });

    const token = tenant.instagramAccessToken;

    const idsToCheck = [
        '17841472318062918',
        '565723226620922',
        '569955036192255'
    ];

    console.log('--- ID IDENTITY CHECK ---');
    for (const id of idsToCheck) {
        try {
            const resp = await axios.get(`https://graph.facebook.com/v19.0/${id}?fields=name,username,id,id_type&access_token=${token}`);
            console.log(`ID ${id}:`, JSON.stringify(resp.data, null, 2));
        } catch (e) {
            console.log(`ID ${id} failed: ${e.response?.data?.error?.message}`);
        }
    }
}

main().finally(() => prisma.$disconnect());
