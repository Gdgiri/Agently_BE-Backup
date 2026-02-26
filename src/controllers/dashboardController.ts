
import { Response, NextFunction } from 'express';
import { PrismaClient } from '@prisma/client';
import { TenantRequest } from '../middlewares/tenantResolver';

const prisma = new PrismaClient();

export const dashboardController = {
    getStats: async (req: TenantRequest, res: Response, next: NextFunction) => {
        try {
            const tenantId = req.tenant!.id;

            // 1. Core Metrics
            const [
                totalSent,
                deliveredCount,
                flowExecutions,
                revenueResult
            ] = await Promise.all([
                prisma.message.count({ where: { tenantId, direction: 'OUTBOUND' } }),
                prisma.message.count({ where: { tenantId, direction: 'OUTBOUND', status: { in: ['DELIVERED', 'READ'] } } }),
                prisma.flowExecution.count({ where: { flow: { tenantId } } }),
                prisma.order.aggregate({
                    where: { tenantId },
                    _sum: { totalAmount: true }
                })
            ]);

            const deliveryRate = totalSent > 0 ? (deliveredCount / totalSent) * 100 : 0;

            // 2. Recent Transactions
            const recentTransactions = await prisma.order.findMany({
                where: { tenantId },
                take: 5,
                orderBy: { createdAt: 'desc' },
                include: { contact: true }
            });

            // 3. Active Bookings/Appointments
            const activeBookings = await prisma.appointment.findMany({
                where: { tenantId },
                take: 5,
                orderBy: { startTime: 'asc' },
                include: { contact: true, staff: true }
            });

            // 4. Time Series Data (last 7 days)
            const sevenDaysAgo = new Date();
            sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

            const activities = await prisma.message.groupBy({
                by: ['createdAt'],
                where: {
                    tenantId,
                    createdAt: { gte: sevenDaysAgo }
                },
                _count: { id: true }
            });

            // Format chart data
            const chartData = activities.map((a: any) => ({
                name: a.createdAt.toLocaleDateString('en-US', { weekday: 'short' }),
                total: a._count.id
            }));

            res.json({
                success: true,
                data: {
                    metrics: {
                        totalMessages: totalSent,
                        deliveryRate: deliveryRate.toFixed(1),
                        flowExecutions,
                        revenue: Number(revenueResult._sum.totalAmount || 0)
                    },
                    recentTransactions: recentTransactions.map((t: any) => ({
                        user: t.contact.name || 'Anonymous',
                        item: 'Purchase', // Could be more specific if items were detailed
                        amount: `$${t.totalAmount}`,
                        time: t.createdAt
                    })),
                    activeBookings: activeBookings.map((b: any) => ({
                        user: b.contact.name || 'Anonymous',
                        role: b.staff?.name || 'Unassigned',
                        rating: '4.9', // Hardcoded for now as schema doesn't have ratings
                        time: b.startTime
                    })),
                    chartData
                }
            });
        } catch (error) {
            next(error);
        }
    }
};
