
import { Router } from 'express';
import { getProducts, getProductById, createProduct, updateProduct, deleteProduct, syncCatalogue, addKnowledge } from '../controllers/productController';
import { resolveTenant } from '../middlewares/tenantResolver';

const router = Router();

// Apply tenant authentication to all product routes
router.use(resolveTenant);

router.get('/', getProducts);
router.get('/:id', getProductById);
router.post('/', createProduct);
router.put('/:id', updateProduct);
router.delete('/:id', deleteProduct);
router.post('/sync-meta', syncCatalogue);
router.post('/:id/knowledge', addKnowledge);

export default router;
