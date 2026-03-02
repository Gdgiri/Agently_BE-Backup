import prisma from '../src/config/database';
import { broadcastWorker } from '../src/workers/broadcastWorker';

async function testBroadcast() {
    console.log('🚀 Starting Broadcast Verification Test...');

    try {
        // 1. Find a campaign to test (or create a dummy one)
        const campaign = await prisma.campaign.findFirst({
            include: { recipients: true }
        });

        if (!campaign) {
            console.log('❌ No campaign found to test. Please create a campaign in the UI first.');
            return;
        }

        console.log(`Found campaign: ${campaign.name} (${campaign.id})`);
        console.log(`Recipients count: ${campaign.recipients.length}`);

        // 2. Trigger worker manually
        console.log('Triggering BroadcastWorker...');
        await broadcastWorker.processCampaign(campaign.id);

        // 3. Verify results
        const updatedCampaign = await prisma.campaign.findUnique({
            where: { id: campaign.id },
            include: { recipients: true }
        });

        console.log('--- Test Results ---');
        console.log(`Status: ${updatedCampaign?.status}`);
        console.log(`Total Sent: ${updatedCampaign?.totalSent}`);
        console.log(`Total Failed: ${updatedCampaign?.totalFailed}`);
        console.log('--------------------');

        if (updatedCampaign?.status === 'COMPLETED') {
            console.log('✅ Test Passed!');
        } else {
            console.log('⚠️ Test finished with status:', updatedCampaign?.status);
        }

    } catch (error) {
        console.error('❌ Test failed with error:', error);
    } finally {
        await prisma.$disconnect();
    }
}

testBroadcast();
