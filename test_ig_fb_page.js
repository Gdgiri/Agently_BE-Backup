
const axios = require('axios');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function testSend() {
    const tenantId = '9847302f-33d0-4a8a-b996-46b1387cda2b';
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });

    const token = tenant.instagramAccessToken;
    const pageId = '569955036192255'; // FB PAGE ID
    const recipientId = '2700982503612426';

    console.log(`Testing with FB PageId: ${pageId}, Recipient (IGID): ${recipientId}`);

    // Test 1: Plain Text
    try {
        const resp = await axios.post(`https://graph.facebook.com/v19.0/${pageId}/messages`, {
            recipient: { id: recipientId },
            message: { text: "Direct Test from Script (FB Page Endpoint)" }
        }, { headers: { Authorization: `Bearer ${token}` } });
        console.log('Success:', resp.data);
    } catch (e) {
        console.log('Failed:', JSON.stringify(e.response?.data?.error || e.message, null, 2));
    }
}

testSend().finally(() => prisma.$disconnect());
