
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
    console.log('🌱 Seeding database...');

    // 1. Create default roles
    const adminRole = await prisma.role.upsert({
        where: { name: 'ADMIN' },
        create: { name: 'ADMIN' },
        update: {},
    });

    const agentRole = await prisma.role.upsert({
        where: { name: 'AGENT' },
        create: { name: 'AGENT' },
        update: {},
    });

    // 2. Create permissions
    const permissions = ['READ_CHAT', 'WRITE_CHAT', 'MANAGE_CONTACTS', 'MANAGE_FLOWS', 'MANAGE_TEMPLATES', 'MANAGE_ORDERS', 'MANAGE_SETTINGS', 'VIEW_ANALYTICS'];
    for (const action of permissions) {
        await prisma.permission.upsert({
            where: { id: action },
            create: { id: action, action, roles: { connect: { id: adminRole.id } } },
            update: {},
        });
    }

    // 3. Create a demo tenant
    const tenant = await prisma.tenant.upsert({
        where: { wabaId: 'DEMO_WABA_001' },
        create: {
            name: 'Demo Business',
            wabaId: 'DEMO_WABA_001',
            accessToken: 'demo-access-token',
            verifyToken: 'demo-verify-token',
            country: 'IN',
            currency: 'INR'
        },
        update: {},
    });

    // 4. Create admin user
    const hashedPassword = await bcrypt.hash('admin123', 12);
    await prisma.user.upsert({
        where: { email: 'admin@demo.com' },
        create: {
            email: 'admin@demo.com',
            password: hashedPassword,
            name: 'Demo Admin',
            roleId: adminRole.id,
            tenantId: tenant.id,
        },
        update: {},
    });

    // 5. Create Sample Contacts
    const contactData = [
        { phoneNumber: '919876543210', name: 'Akhil Kumar' },
        { phoneNumber: '919876543211', name: 'Priya Sharma' },
        { phoneNumber: '919876543212', name: 'Rahul Patel' },
        { phoneNumber: '6581234567', name: 'Lee Min-ho' } // Singapore Contact
    ];

    const createdContacts = [];
    for (const data of contactData) {
        const contact = await prisma.contact.upsert({
            where: { phoneNumber_tenantId: { phoneNumber: data.phoneNumber, tenantId: tenant.id } },
            create: { ...data, tenantId: tenant.id },
            update: {},
        });
        createdContacts.push(contact);
    }

    // 6. Create Sample Transactions (Orders)
    console.log('📦 Creating sample transactions...');
    for (let i = 0; i < 5; i++) {
        const contact = createdContacts[i % createdContacts.length];
        await prisma.order.create({
            data: {
                tenantId: tenant.id,
                contactId: contact.id,
                totalAmount: (Math.random() * 5000 + 500).toFixed(2),
                status: 'COMPLETED',
            }
        });
    }

    // 7. Create Sample Staff
    console.log('👥 Creating sample staff...');
    const staffNames = ['Alex Rivera', 'Emma Stone'];
    for (const staffName of staffNames) {
        await prisma.staff.upsert({
            where: { name_tenantId: { name: staffName, tenantId: tenant.id } },
            create: { name: staffName, tenantId: tenant.id, role: 'Agent' },
            update: {},
        });
    }

    console.log('✅ Seeding complete!');
    console.log('📧 Login: admin@demo.com / admin123');
}

main()
    .catch((e) => {
        console.error('❌ Seeding failed:', e);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());
