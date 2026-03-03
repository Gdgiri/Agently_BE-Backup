
const { PrismaClient } = require('@prisma/client');
const axios = require('axios');
const prisma = new PrismaClient();

async function main() {
    const tenantId = '9847302f-33d0-4a8a-b996-46b1387cda2b';
    const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId }
    });

    if (!tenant || !tenant.instagramAccessToken) {
        console.log('❌ No tenant found with an Instagram Access Token.');
        return;
    }

    const token = tenant.instagramAccessToken;
    console.log(`Inspecting token for tenant: ${tenant.id}...`);
    console.log(`Token starts with: ${token.substring(0, 10)}...`);

    try {
        // 1. Check Identity
        const meResponse = await axios.get('https://graph.facebook.com/v19.0/me', {
            params: { fields: 'id,name', access_token: token }
        });
        console.log('\n--- TOKEN IDENTITY ---');
        console.log(JSON.stringify(meResponse.data, null, 2));

        // 2. Check Permissions
        const permResponse = await axios.get(`https://graph.facebook.com/v19.0/${meResponse.data.id}/permissions`, {
            params: { access_token: token }
        });
        console.log('\n--- TOKEN PERMISSIONS ---');
        const perms = permResponse.data.data.filter(p => p.status === 'granted').map(p => p.permission);
        console.log(perms.join(', '));

        // 3. Check Accounts again
        const accResponse = await axios.get('https://graph.facebook.com/v19.0/me/accounts', {
            params: { fields: 'instagram_business_account,name', access_token: token }
        });
        console.log('\n--- LINKED ACCOUNTS ---');
        console.log(JSON.stringify(accResponse.data.data, null, 2));

    } catch (error) {
        console.error('❌ Error fetching from Meta:', error.response?.data?.error || error.message);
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
