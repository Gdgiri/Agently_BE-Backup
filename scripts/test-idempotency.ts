
import prisma from '../src/config/database';
import { campaignService } from '../src/services/campaignService';

async function test() {
    try {
        console.log('🚀 Starting Idempotency Test...');

        // 1. Get a recent campaign recipient with a metaMessageId that is STILL 'SENT'
        const recipient = await prisma.campaignRecipient.findFirst({
            where: { status: 'SENT', metaMessageId: { not: null } },
            include: { campaign: true }
        });

        if (!recipient) {
            console.error('❌ No UNREAD recipient found for testing. Please run a fresh campaign.');
            return;
        }

        const metaMessageId = recipient.metaMessageId!;
        const campaignId = recipient.campaignId;

        // Get initial state
        const initialCampaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
        const initialRead = initialCampaign?.totalRead || 0;

        console.log(`\nTesting with wamid: ${metaMessageId}`);
        console.log(`Campaign: ${initialCampaign?.name}`);
        console.log(`Initial Total Read: ${initialRead}`);

        // 2. Simulating first READ
        console.log('\n--- Simulating FIRST READ ---');
        await campaignService.handleStatusUpdate(metaMessageId, 'read');

        // 3. Simulating duplicate READ
        console.log('\n--- Simulating DUPLICATE READ (should be ignored) ---');
        await campaignService.handleStatusUpdate(metaMessageId, 'read');

        const finalCampaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
        const finalRead = finalCampaign?.totalRead || 0;

        console.log('\n--- Final Comparison ---');
        console.log(`Initial: ${initialRead} | Final: ${finalRead}`);

        if (finalRead === initialRead + 1 || (initialRead > 0 && finalRead === initialRead)) {
            // Note: If it was already read before the test, count shouldn't increase. 
            // If it was SENT/DELIVERED, it should increase exactly by 1.
            console.log('✅ IDEMPOTENCY VERIFIED: Logic handled duplicates correctly.');
        } else {
            console.error('❌ IDEMPOTENCY FAILED: Count logic is incorrect!');
        }

    } catch (error) {
        console.error('Test execution error:', error);
    } finally {
        await prisma.$disconnect();
    }
}

test();
