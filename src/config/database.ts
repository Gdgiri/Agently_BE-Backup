
import { PrismaClient } from '@prisma/client';

// ─── Singleton Prisma Client ──────────────────────────────────────────────────
// Connection pool configured via DATABASE_URL params (see .env):
//   connection_limit=5  → safe for Railway free tier
//   pool_timeout=20     → wait up to 20s for a free connection
//   connect_timeout=30  → abort new connection after 30s
//   socket_timeout=30   → close idle socket before Railway's ~60s proxy timeout

const prisma = new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

// ─── Keep-alive: transparent reconnect on idle-disconnect ─────────────────────
// Railway's TCP proxy kills idle connections silently (P1001 / P1017 errors).
// withReconnect() wraps any Prisma query call and retries once after reconnecting.
// Use it in controllers/services when needed:
//   const orders = await withReconnect(() => prisma.webhookOrder.findMany(...));
//
// NOTE: Not used as $use/$extends to preserve PrismaClient type inference on
//       all files that import `prisma` directly.

export async function withReconnect<T>(queryFn: () => Promise<T>): Promise<T> {
    const MAX_RETRIES = 2;
    let attempt = 0;

    while (attempt < MAX_RETRIES) {
        try {
            return await queryFn();
        } catch (err: any) {
            attempt++;

            const isConnError =
                err?.code === 'P1001' ||
                err?.code === 'P1017' ||
                err?.message?.includes("Can't reach database") ||
                err?.message?.includes('Connection refused') ||
                err?.message?.includes('socket hang up');

            if (isConnError && attempt < MAX_RETRIES) {
                console.warn(
                    `[DB] Connection lost (attempt ${attempt}/${MAX_RETRIES - 1}), reconnecting…`
                );
                await prisma.$disconnect().catch(() => { });
                await new Promise(r => setTimeout(r, 500 * attempt));
                await prisma.$connect().catch(() => { });
                continue;
            }

            throw err;
        }
    }

    // Unreachable — satisfies TypeScript
    throw new Error('[DB] withReconnect: exceeded max retries');
}

// ─── Graceful shutdown ────────────────────────────────────────────────────────
process.on('beforeExit', async () => {
    await prisma.$disconnect();
});

export default prisma;
