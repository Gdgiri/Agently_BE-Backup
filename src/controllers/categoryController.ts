import { Response } from 'express';
import prisma from '../config/database';
import { TenantRequest } from '../middlewares/tenantResolver';

export const categoryController = {
  // GET /categories?type=Electronics
  getAll: async (req: TenantRequest, res: Response) => {
    try {
      const tenantId = req.tenant?.id;
      if (!tenantId) return res.status(401).json({ error: 'Unauthorized' });

      const { type } = req.query;
      const categories = await (prisma as any).category.findMany({
        where: {
          tenantId,
          ...(type ? { type: String(type) } : {})
        },
        include: { _count: { select: { products: true } } },
        orderBy: { name: 'asc' }
      });
      res.json(categories);
    } catch (e) {
      console.error('[Category] getAll error:', e);
      res.status(500).json({ error: 'Failed to fetch categories' });
    }
  },

  // GET /categories/types — distinct product types for this tenant
  getTypes: async (req: TenantRequest, res: Response) => {
    try {
      const tenantId = req.tenant?.id;
      if (!tenantId) return res.status(401).json({ error: 'Unauthorized' });

      const results = await prisma.product.findMany({
        where: { tenantId, type: { not: null } },
        distinct: ['type'],
        select: { type: true },
        orderBy: { type: 'asc' }
      });
      const types = results.map((r: any) => r.type).filter(Boolean);
      res.json(types);
    } catch (e) {
      console.error('[Category] getTypes error:', e);
      res.status(500).json({ error: 'Failed to fetch types' });
    }
  },

  // POST /categories
  create: async (req: TenantRequest, res: Response) => {
    try {
      const tenantId = req.tenant?.id;
      if (!tenantId) return res.status(401).json({ error: 'Unauthorized' });

      const { name, type } = req.body;
      if (!name) return res.status(400).json({ error: 'Category name is required' });

      const category = await (prisma as any).category.create({
        data: {
          name,
          type: type || null,
          tenant: { connect: { id: tenantId } }
        }
      });
      res.status(201).json(category);
    } catch (e: any) {
      if (e.code === 'P2002') {
        return res.status(409).json({ error: 'Category already exists for this type' });
      }
      console.error('[Category] create error:', e);
      res.status(500).json({ error: 'Failed to create category' });
    }
  },

  // PUT /categories/:id
  update: async (req: TenantRequest, res: Response) => {
    try {
      const tenantId = req.tenant?.id;
      if (!tenantId) return res.status(401).json({ error: 'Unauthorized' });

      const { id } = req.params;
      const { name, type } = req.body;
      const category = await (prisma as any).category.update({
        where: { id },
        data: { name, type }
      });
      res.json(category);
    } catch (e) {
      console.error('[Category] update error:', e);
      res.status(500).json({ error: 'Failed to update category' });
    }
  },

  // DELETE /categories/:id
  delete: async (req: TenantRequest, res: Response) => {
    try {
      const tenantId = req.tenant?.id;
      if (!tenantId) return res.status(401).json({ error: 'Unauthorized' });

      const { id } = req.params;
      // Detach products before deleting to avoid FK constraint error
      await (prisma as any).product.updateMany({
        where: { categoryId: id, tenantId },
        data: { categoryId: null }
      });
      await (prisma as any).category.delete({ where: { id } });
      res.json({ success: true });
    } catch (e) {
      console.error('[Category] delete error:', e);
      res.status(500).json({ error: 'Failed to delete category' });
    }
  }
};
