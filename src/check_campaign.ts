import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function check() {
  try {
    const campaign = await prisma.campaign.findFirst({
      orderBy: { createdAt: 'desc' },
      include: {
        recipients: {
          include: { contact: true }
        }
      }
    });

    if (!campaign) {
      console.log('--- NO CAMPAIGNS FOUND ---');
      return;
    }

    console.log('--- LATEST CAMPAIGN STATUS ---');
    console.log(`Campaign Name: ${campaign.name}`);
    console.log(`Campaign ID:   ${campaign.id}`);
    console.log(`Status:        ${campaign.status}`);
    console.log(`Total Sent:    ${campaign.totalSent}`);
    console.log(`Total Failed:  ${campaign.totalFailed}`);
    console.log(`Total Delivered: ${campaign.totalDelivered}`);
    console.log(`Total Read:      ${campaign.totalRead}`);
    console.log('------------------------------');

    if (campaign.recipients.length > 0) {
      console.log('RECIPIENTS:');
      campaign.recipients.forEach(r => {
        console.log(`- ${r.contact.phoneNumber}: Status=${r.status}, Error=${r.errorMessage || 'None'}, WAMID=${r.metaMessageId || 'N/A'}`);
      });
    }

    // Also check Template
    if (campaign.templateId) {
      const template = await prisma.messageTemplate.findUnique({
        where: { id: campaign.templateId }
      });
      console.log('\n--- LINKED TEMPLATE ---');
      if (template) {
        console.log(`Template Name: ${template.name}`);
        console.log(`Language:      ${template.language}`);
        console.log(`Category:      ${template.category}`);
        console.log(`Last Synced:   ${template.lastSyncedAt}`);
      } else {
        console.log('ERROR: Linked Template ID not found in database!');
      }
    }

    // Also check Tenant config
    const tenant = await prisma.tenant.findUnique({
        where: { id: campaign.tenantId }
    });
    console.log('\n--- TENANT CONFIG ---');
    console.log(`WABA ID: ${tenant?.wabaId ? 'Present' : 'MISSING'}`);
    console.log(`Phone ID: ${tenant?.phoneNumberId ? 'Present' : 'MISSING'}`);
    console.log(`Access Token: ${tenant?.accessToken ? 'Present (First 10: ' + tenant.accessToken.substring(0, 11) + '...)' : 'MISSING'}`);

  } catch (e) {
    console.error('ERROR during check:', e);
  } finally {
    await prisma.$disconnect();
  }
}

check();
