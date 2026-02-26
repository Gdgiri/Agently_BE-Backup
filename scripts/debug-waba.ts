
import prisma from './src/config/database';
import axios from 'axios';

async function run() {
    try {
        const tenant = await prisma.tenant.findFirst();
        if (!tenant || !tenant.accessToken || !tenant.wabaId) {
            console.error('No tenant or missing credentials');
            return;
        }

        console.log('Fetching WABA info for:', tenant.wabaId);
        const res = await axios.get(`https://graph.facebook.com/v19.0/${tenant.wabaId}`, {
            headers: { Authorization: `Bearer ${tenant.accessToken}` }
        });
        console.log('WABA Data:', JSON.stringify(res.data, null, 2));
    } catch (error: any) {
        console.error('Error:', error.response?.data || error.message);
    } finally {
        await prisma.$disconnect();
    }
}

run();
