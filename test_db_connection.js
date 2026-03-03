
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function testConnection() {
    console.log('Testing connection to database...');
    try {
        const result = await prisma.$queryRaw`SELECT 1 as result`;
        console.log('✅ Connectivity successful:', result);
    } catch (error) {
        console.error('❌ Connectivity failed:', error.message);
    } finally {
        await prisma.$disconnect();
    }
}

testConnection();
