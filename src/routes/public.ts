
import { Router } from 'express';
import { publicApiController } from '../controllers/publicApiController';
import { authenticateApiKey } from '../middlewares/apiKeyAuth';
import rateLimit from 'express-rate-limit';

const router = Router();

// Rate limit for public API
const publicApiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // limit each IP to 100 requests per windowMs
    message: {
        success: false,
        error: "Too many requests, please try again later.",
        source: "security"
    }
});

router.post('/send-template',
    publicApiLimiter,
    (req, res, next) => authenticateApiKey(req as any, res, next),
    (req, res, next) => publicApiController.sendTemplate(req as any, res, next)
);

router.post('/webhooks/customers',
    publicApiLimiter,
    (req, res, next) => authenticateApiKey(req as any, res, next),
    (req, res, next) => publicApiController.ingestCustomer(req as any, res, next)
);

export default router;
