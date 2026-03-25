const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function purgeRag() {
  const tenantId = '9847302f-33d0-4a8a-b996-46b1387cda2b'; 
  console.log(`[RAG_PURGE] 🧹 Starting Root Purge for tenant ${tenantId}...`);

  try {
    // 1. Find all sources for the tenant
    const sources = await prisma.ragSource.findMany({
      where: { tenantId },
      select: { id: true }
    });
    const sourceIds = sources.map(s => s.id);
    console.log(`[RAG_PURGE] 🔎 Found ${sourceIds.length} sources for tenant.`);

    // 2. Delete all vectorized chunks linked to those sources
    if (sourceIds.length > 0) {
      const chunkCount = await prisma.ragChunk.deleteMany({
        where: { sourceId: { in: sourceIds } }
      });
      console.log(`[RAG_PURGE] 🗑️ Deleted ${chunkCount.count} RagChunks.`);
    }

    // 3. Delete all RAG sources
    const sourceCount = await prisma.ragSource.deleteMany({
      where: { tenantId }
    });
    console.log(`[RAG_PURGE] 🗑️ Deleted ${sourceCount.count} RagSources.`);

    console.log(`[RAG_PURGE] ✨ DONE. Brain is now a Blank Slate.`);

  } catch (error) {
    console.error(`[RAG_PURGE] ❌ FAILED:`, error.message);
  } finally {
    await prisma.$disconnect();
  }
}

purgeRag();
