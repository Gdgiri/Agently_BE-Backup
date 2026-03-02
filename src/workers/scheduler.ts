import cron from 'node-cron';
import { broadcastWorker } from './broadcastWorker';

export class Scheduler {
    /**
     * Start the background scheduler
     */
    static init() {
        console.log('[Scheduler] Initializing WhatsApp Broadcast Scheduler...');

        // Run every minute
        cron.schedule('* * * * *', async () => {
            try {
                // console.log('[Scheduler] Checking for scheduled campaigns...');
                await broadcastWorker.processScheduledCampaigns();
            } catch (error) {
                console.error('[Scheduler] Error in broadcast cron job:', error);
            }
        });

        // Optional: Cleanup old logs or failed recipients job every midnight
        cron.schedule('0 0 * * *', async () => {
            console.log('[Scheduler] Running daily maintenance...');
            // Add maintenance logic here if needed
        });
    }
}
