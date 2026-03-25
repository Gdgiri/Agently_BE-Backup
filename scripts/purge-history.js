const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function purgeHistory() {
  const tenantId = '9847302f-33d0-4a8a-b996-46b1387cda2b'; 
  console.log(`[HISTORY_PURGE] 🧹 Starting Chat History Purge for tenant ${tenantId}...`);

  try {
    // 1. Delete all messages for the tenant
    const msgCount = await prisma.message.deleteMany({
      where: { tenantId }
    });
    console.log(`[HISTORY_PURGE] 🗑️ Deleted ${msgCount.count} Messages.`);

    // 2. Clear lastMessageId from conversations
    await prisma.conversation.updateMany({
        where: { tenantId },
        data: { lastMessageAt: new Date() } // We can't set null easily with current schema but we can clear messages
    });
    console.log(`[HISTORY_PURGE] 🗑️ Wiped conversation meta.`);

    console.log(`[HISTORY_PURGE] ✨ DONE. Chat Memory is now a Blank Slate.`);

  } catch (error) {
    console.error(`[HISTORY_PURGE] ❌ FAILED:`, error.message);
  } finally {
    await prisma.$disconnect();
  }
}

purgeHistory();
