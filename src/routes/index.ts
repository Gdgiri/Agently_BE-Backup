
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


import uploadRoutes from './upload';

const router = Router();

// 1. Unauthenticated / Public Routes (Must be first)
router.use('/auth', authRoutes);
router.use('/webhooks', webhookRoutes); // Includes /whatsapp
router.use('/debug', debugRoutes);
router.use('/public', publicRoutes);
router.use('/upload', uploadRoutes);

// 2. Tenant-scoped routes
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

export default router;
