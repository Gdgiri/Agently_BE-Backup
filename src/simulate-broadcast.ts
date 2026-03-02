import prisma from '../src/config/database';
import { broadcastWorker } from '../src/workers/broadcastWorker';

/**
 * SIMULATION TEST: This script will find a DRAFT campaign and process it.
 * If no campaign exists, it will guide you to create one.
 */
async function runSimulation() {
    console.log('--------------------------------------------------');
    console.log('🧪 WhatsApp Broadcast Simulation Test');
    console.log('--------------------------------------------------');

    try {
        // 1. Check for a campaign
        const campaign = await prisma.campaign.findFirst({
            where: { status: 'DRAFT' },
            include: {
                _count: { select: { recipients: true } },
                tenant: true
            }
        });

        if (!campaign) {
            console.log('❌ No DRAFT campaign found to test.');
            console.log('💡 Step 1: Create a campaign in your UI or via API.');
            console.log('💡 Step 2: Ensure the campaign has at least 1 recipient.');
            return;
        }

        console.log(`✅ Found Campaign: "${campaign.name}"`);
        console.log(`👥 Recipient Count: ${campaign._count.recipients}`);
        console.log(`🏢 Tenant: ${campaign.tenant.name} (${campaign.tenantId})`);

        // 2. Validate Credentials
        if (!campaign.tenant.accessToken || !campaign.tenant.phoneNumberId) {
            console.log('⚠️ Warning: Tenant missing Meta credentials. Broadcast will fail but we can still test the logic.');
        }

        // 3. Trigger via Worker (Same as Scheduler/API)
        console.log('\n🚀 Triggering BroadcastWorker.processCampaign...');
        console.log('   (This will process in chunks of 20 and update the DB)\n');

        await broadcastWorker.processCampaign(campaign.id);

        // 4. Verify Final State
        const result = await prisma.campaign.findUnique({
            where: { id: campaign.id },
            select: {
                status: true,
                totalSent: true,
                totalFailed: true,
                completedAt: true
            }
        });

        console.log('--------------------------------------------------');
        console.log('📊 SIMULATION RESULTS:');
        console.log(`   Final Status: ${result?.status}`);
        console.log(`   Total Sent:   ${result?.totalSent}`);
        console.log(`   Total Failed: ${result?.totalFailed}`);
        console.log(`   Finished At:  ${result?.completedAt}`);
        console.log('--------------------------------------------------');

        if (result?.status === 'COMPLETED') {
            console.log('✅ Success! The broadcast flow worked correctly.');
        } else {
            console.log('❌ Logic failed or credentials were invalid.');
        }

    } catch (error: any) {
        console.error('💥 Error during simulation:', error.message);
    } finally {
        await prisma.$disconnect();
    }
}

runSimulation();
