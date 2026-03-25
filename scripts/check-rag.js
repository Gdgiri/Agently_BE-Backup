const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function checkRagStatus() {
  const tenantId = '9847302f-33d0-4a8a-b996-46b1387cda2b'; 
  console.log(`[RAG_DIAGNOSTIC] 🔍 Checking RAG Identity for tenant ${tenantId}...`);

  try {
    const sources = await prisma.ragSource.findMany({
      where: { tenantId },
      select: { id: true, title: true, type: true }
    });
    console.log(`[RAG_DIAGNOSTIC] 📑 Found ${sources.length} sources.`);
    sources.forEach(s => console.log(`   - ${s.title} (${s.type})`));

    const sourceIds = sources.map(s => s.id);
    const chunkCount = await prisma.ragChunk.count({
      where: { sourceId: { in: sourceIds } }
    });
    console.log(`[RAG_DIAGNOSTIC] 🧩 Found ${chunkCount} vectorized chunks for those sources.`);

  } catch (error) {
    console.error(`[RAG_DIAGNOSTIC] ❌ FAILED:`, error.message);
  } finally {
    await prisma.$disconnect();
  }
}

checkRagStatus();
