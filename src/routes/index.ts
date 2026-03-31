import { Router } from 'express';
import authRoutes from './auth';
import contactRoutes from './contacts';
import chatRoutes from './chat';
import templateRoutes from './templates';
import flowRoutes from './flows';
import orderRoutes from './orders';
import appointmentRoutes from './appointments';
import aiRoutes from './ai';
import webhookRoutes from './webhooks';
import publicRoutes from './public';
import tagRoutes from './tags';
import campaignRoutes from './campaigns';
import productRoutes from './products';
import catalogRoutes from './catalogs';
import dashboardRoutes from './dashboard';
import tenantRoutes from './tenant';
import debugRoutes from './debug';
import webhookOrderRoutes from './webhookOrders';
import settingsRoutes from './settings';
import broadcastRoutes from './broadcast.routes';
import uploadRoutes from './upload';
import staffRoutes from './staff';
import categoryRoutes from './category';
import leadIntelligenceRoutes from '../modules/lead-intelligence/routes/leadIntelligence.routes';
import botStudioRoutes from '../modules/bot-studio/routes/botStudio.routes';
import ragRoutes from '../modules/rag/routes/rag.routes';
import { paymentController } from '../controllers/paymentController';
import { authenticate } from '../middlewares/auth';
import { resolveTenant } from '../middlewares/tenantResolver';

const router = Router();

// 1. Unauthenticated / Public Routes
router.use('/auth', authRoutes);
router.use('/webhooks', webhookRoutes);
router.use('/debug', debugRoutes);
router.use('/public', publicRoutes);
router.use('/upload', uploadRoutes);

// Payment Routes (Public)
router.post('/payment/webhook', paymentController.handleWebhook);
router.post('/payment/stripe/webhook/:tenantId', paymentController.stripeWebhook);
router.get('/payment/callback', paymentController.handleCallback);

// 2. Tenant-scoped routes (Protected)
router.use(authenticate);
router.use(resolveTenant);

router.use('/contacts', contactRoutes);
router.use('/tags', tagRoutes);
router.use('/chat', chatRoutes);
router.use('/templates', templateRoutes);
router.use('/flows', flowRoutes);
router.use('/orders', orderRoutes);
router.use('/appointments', appointmentRoutes);
router.use('/ai', aiRoutes);
router.use('/products', productRoutes);
router.use('/catalogs', catalogRoutes);
router.use('/campaigns', campaignRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/tenant', tenantRoutes);
router.use('/webhook-orders', webhookOrderRoutes);
router.use('/settings', settingsRoutes);
router.use('/broadcast', broadcastRoutes);
router.use('/staff', staffRoutes);
router.use('/categories', categoryRoutes);
router.use('/leads', leadIntelligenceRoutes);
router.use('/bot-studio', botStudioRoutes);
router.use('/rag', ragRoutes);

export default router;
