import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('🚀 Starting Data Migration: category -> type');
  
  const products = await prisma.product.findMany({
    where: {
      type: null,
      category: { not: null }
    }
  });

  console.log(`🔍 Found ${products.length} products to migrate.`);

  let migratedCount = 0;
  for (const product of products) {
    await prisma.product.update({
      where: { id: product.id },
      data: { type: product.category }
    });
    migratedCount++;
    if (migratedCount % 5 === 0) console.log(`✅ Migrated ${migratedCount} products...`);
  }

  console.log(`✨ Migration complete! Total ${migratedCount} products updated.`);
}

main()
  .catch((e) => {
    console.error('❌ Migration failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
