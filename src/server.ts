import dotenv from 'dotenv';
dotenv.config();

import app from './app';
import { PrismaClient } from '@prisma/client';
import { createServer } from 'http';
import { socketService } from './socket';
import { bootstrapEventListeners } from './events/bootstrap';
import { Scheduler } from './workers/scheduler';
import { emailPollingService } from './services/emailPollingService';

const PORT = process.env.PORT || 3000;
const prisma = new PrismaClient();
const httpServer = createServer(app);

async function bootstrap() {
    try {
        await prisma.$connect();
        console.log('✅ Connected to Database');
        console.log('📡 Meta Verify Token loaded:', process.env.META_VERIFY_TOKEN ? 'YES' : 'MISSING ❌');

        // Initialize event-driven services
        bootstrapEventListeners();
        console.log('✅ Event listeners bootstrapped');

        // Initialize Socket.io
        socketService.init(httpServer);
        console.log('✅ Real-time Socket.io initialized');

        // Initialize Scheduler
        Scheduler.init();
        console.log('✅ Scheduler initialized');

        // Start Email Polling
        emailPollingService.start();
        console.log('✅ Email Polling service started');

        httpServer.listen(PORT, () => {
            console.log(`🚀 WhatsApp OS Server running on port ${PORT} (HTTP + WS)`);
            console.log(`📡 API: http://localhost:${PORT}/api/v1`);
            console.log(`💚 Health: http://localhost:${PORT}/health`);
        });
    } catch (error) {
        console.error('❌ Failed to start server:', error);
        process.exit(1);
    }
}

// Graceful shutdown
process.on('SIGINT', async () => {
    console.log('\n🛑 Shutting down...');
    await prisma.$disconnect();
    process.exit(0);
});

process.on('SIGTERM', async () => {
    await prisma.$disconnect();
    process.exit(0);
});

bootstrap();
