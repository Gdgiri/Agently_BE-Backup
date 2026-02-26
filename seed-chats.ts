
import prisma from './src/config/database';

async function seed() {
    try {
        console.log('🚀 Seeding real chat data...');
        const contacts = await prisma.contact.findMany();

        for (const contact of contacts) {
            // 1. Create Conversation
            let conv = await prisma.conversation.findFirst({
                where: {
                    contactId: contact.id,
                    tenantId: contact.tenantId,
                    status: 'OPEN'
                }
            });

            if (!conv) {
                conv = await prisma.conversation.create({
                    data: {
                        contactId: contact.id,
                        tenantId: contact.tenantId,
                        status: 'OPEN',
                        lastMessageAt: new Date()
                    }
                });
            }

            console.log(`✅ Conv for ${contact.name || contact.phoneNumber}`);

            // 2. Add Messages
            const m1 = await prisma.message.create({
                data: {
                    conversationId: conv.id,
                    tenantId: contact.tenantId,
                    content: `Hello, this is ${contact.name || 'a customer'}. I have a question about my last order.`,
                    direction: 'INBOUND',
                    type: 'TEXT',
                    status: 'RECEIVED'
                }
            });

            const m2 = await prisma.message.create({
                data: {
                    conversationId: conv.id,
                    tenantId: contact.tenantId,
                    content: `Hi ${contact.name || ''}! We'd be happy to help. What seems to be the issue?`,
                    direction: 'OUTBOUND',
                    type: 'TEXT',
                    status: 'READ'
                }
            });

            console.log(`   📝 Messages added`);
        }

        console.log('✨ Chat seeding complete!');
    } catch (e) {
        console.error('❌ Seeding failed:', e);
    } finally {
        await prisma.$disconnect();
    }
}

seed();
