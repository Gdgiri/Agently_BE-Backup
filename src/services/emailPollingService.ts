
import prisma from '../config/database';
import { emailService } from './emailService';

class EmailPollingService {
    private isPolling = false;
    private timer: NodeJS.Timeout | null = null;
    private intervalMs = 60000; // 1 minute polling

    start() {
        if (this.timer) return;
        console.log('[EmailPollingService] Starting polling service...');
        this.timer = setInterval(() => this.pollAll(), this.intervalMs);
        // Initial poll
        this.pollAll();
    }

    stop() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        console.log('[EmailPollingService] Polling service stopped.');
    }

    private async pollAll() {
        if (this.isPolling) return;
        this.isPolling = true;

        try {
            // Find all tenants that have IMAP configured
            const tenants = await (prisma.tenant as any).findMany({
                where: {
                    emailImapHost: { not: null },
                    emailUser: { not: null },
                    emailPassword: { not: null }
                },
                select: { id: true }
            });


            for (const tenant of tenants) {
                await emailService.fetchNewEmails(tenant.id);
            }
        } catch (error: any) {
            console.error('[EmailPollingService] Polling error:', error.message);
        } finally {
            this.isPolling = false;
        }
    }
}

export const emailPollingService = new EmailPollingService();
