
const axios = require('axios');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function testSend() {
    const tenantId = '9847302f-33d0-4a8a-b996-46b1387cda2b';
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });

    const token = tenant.instagramAccessToken;
    const pageId = tenant.instagramPageId;
    const recipientId = '2700982503612426'; // From user logs

    console.log(`Testing with PageId: ${pageId}, Recipient: ${recipientId}`);

    // Test 1: Plain Text
    try {
        console.log('--- Test 1: Plain Text ---');
        const resp = await axios.post(`https://graph.facebook.com/v19.0/${pageId}/messages`, {
            recipient: { id: recipientId },
            message: { text: "Test: Manual Plain Text" }
        }, { headers: { Authorization: `Bearer ${token}` } });
        console.log('Success:', resp.data);
    } catch (e) {
        console.log('Failed:', JSON.stringify(e.response?.data?.error || e.message, null, 2));
    }

    // Test 2: Quick Replies
    try {
        console.log('--- Test 2: Quick Replies ---');
        const resp = await axios.post(`https://graph.facebook.com/v19.0/${pageId}/messages`, {
            recipient: { id: recipientId },
            message: {
                text: "Test: Quick Replies",
                quick_replies: [
                    { content_type: 'text', title: 'Yes', payload: 'yes' },
                    { content_type: 'text', title: 'No', payload: 'no' }
                ]
            }
        }, { headers: { Authorization: `Bearer ${token}` } });
        console.log('Success:', resp.data);
    } catch (e) {
        console.log('Failed:', JSON.stringify(e.response?.data?.error || e.message, null, 2));
    }
}

testSend().finally(() => prisma.$disconnect());
