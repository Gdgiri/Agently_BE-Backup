
import axios from 'axios';

async function test() {
    try {
        const loginRes = await axios.post('http://localhost:5000/api/v1/auth/login', {
            email: 'admin@demo.com',
            password: 'admin123'
        });
        const token = loginRes.data.data.token;
        console.log('Token obtained');

        const convRes = await axios.get('http://localhost:5000/api/v1/chat/conversations', {
            headers: { Authorization: `Bearer ${token}` }
        });
        console.log('Conversations:', JSON.stringify(convRes.data, null, 2));
    } catch (e: any) {
        console.error('Error:', e.response?.data || e.message);
    }
}

test();
