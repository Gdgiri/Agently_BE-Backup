
const { PrismaClient } = require('@prisma/client');
const axios = require('axios');
const prisma = new PrismaClient();

async function main() {
    const tenantId = '9847302f-33d0-4a8a-b996-46b1387cda2b';
    const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId }
    });

    if (!tenant || !tenant.instagramAccessToken) {
        console.log('TENANT OR TOKEN NOT FOUND');
        return;
    }

    const token = tenant.instagramAccessToken;
    console.log(`Using Token starting with: ${token.substring(0, 15)}`);

    const idsToCheck = [
        tenant.instagramPageId,
        '17841472318062918',
        '565723226620922',
        '569955036192255'
    ];

    // 1. Check Token Identity
    try {
        const debug = await axios.get(`https://graph.facebook.com/debug_token?input_token=${token}&access_token=${token}`);
        console.log('--- TOKEN DEBUG ---');
        console.log(JSON.stringify(debug.data.data, null, 2));
    } catch (e) {
        console.log('TOKEN DEBUG FAILED (likely lack of app secret/token permissions)');
    }

    // 2. Check IDs
    console.log('--- ID CHECKS ---');
    for (const id of [...new Set(idsToCheck.filter(i => i))]) {
        try {
            const resp = await axios.get(`https://graph.facebook.com/v19.0/${id}?fields=name,username,id&access_token=${token}`);
            console.log(`ID ${id} (${resp.data.name}): SUCCESS`);

            // Also check if we can reach /messages
            try {
                await axios.get(`https://graph.facebook.com/v19.0/${id}/messages?access_token=${token}`);
                console.log(`  - /messages access: OK`);
            } catch (me) {
                console.log(`  - /messages access FAILED: ${me.response?.data?.error?.message}`);
            }
        } catch (e) {
            console.log(`ID ${id} failed: ${e.response?.data?.error?.message}`);
        }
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
