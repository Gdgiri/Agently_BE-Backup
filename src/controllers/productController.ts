
import { Response } from 'express';
import { ProductService } from '../services/productService';
import { TenantRequest } from '../middlewares/tenantResolver';

const productService = new ProductService();

export const getProducts = async (req: TenantRequest, res: Response) => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(401).json({ message: 'Unauthorized' });
        const products = await productService.getAll(tenantId);
        res.json({ success: true, data: products });
    } catch (error) {
        console.error('Error fetching products:', error);
        res.status(500).json({ success: false, message: 'Failed to fetch products' });
    }
};

export const getProductById = async (req: TenantRequest, res: Response) => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(401).json({ message: 'Unauthorized' });
        const { id } = req.params;
        const product = await productService.getById(id as string, tenantId);
        if (!product) {
            return res.status(404).json({ success: false, message: 'Product not found' });
        }
        res.json({ success: true, data: product });
    } catch (error) {
        console.error('Error fetching product:', error);
        res.status(500).json({ success: false, message: 'Failed to fetch product' });
    }
};

export const createProduct = async (req: TenantRequest, res: Response) => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(401).json({ message: 'Unauthorized' });
        const product = await productService.create(tenantId, req.body);
        res.status(201).json({ success: true, data: product });
    } catch (error) {
        console.error('Error creating product:', error);
        res.status(500).json({ success: false, message: 'Failed to create product' });
    }
};

export const updateProduct = async (req: TenantRequest, res: Response) => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(401).json({ message: 'Unauthorized' });
        const { id } = req.params;
        const product = await productService.update(id as string, tenantId, req.body);
        res.json({ success: true, data: product });
    } catch (error) {
        console.error('Error updating product:', error);
        res.status(500).json({ success: false, message: 'Failed to update product' });
    }
};

export const deleteProduct = async (req: TenantRequest, res: Response) => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(401).json({ message: 'Unauthorized' });
        const { id } = req.params;
        await productService.delete(id as string, tenantId);
        res.json({ success: true, message: 'Product deleted' });
    } catch (error) {
        console.error('Error deleting product:', error);
        res.status(500).json({ success: false, message: 'Failed to delete product' });
    }
};

export const syncCatalogue = async (req: TenantRequest, res: Response) => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(401).json({ message: 'Unauthorized' });
        const result = await productService.syncWithMeta(tenantId);
        res.json({ success: true, data: result });
    } catch (error) {
        console.error('Error syncing catalogue:', error);
        res.status(500).json({
            success: false, 
            message: error instanceof Error ? error.message : 'Failed to sync catalogue'
        });
    }
};

export const addKnowledge = async (req: TenantRequest, res: Response) => {
    try {
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(401).json({ message: 'Unauthorized' });
        const { id } = req.params;
        const knowledge = await productService.addKnowledge(id as string, tenantId, req.body);
        res.status(201).json({ success: true, data: knowledge });
    } catch (error) {
        console.error('Error adding knowledge:', error);
        res.status(500).json({ success: false, message: 'Failed to add knowledge' });
    }
};
