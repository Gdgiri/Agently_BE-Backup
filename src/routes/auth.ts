
import { Router } from 'express';
import { authController } from '../controllers/authController';
import { validate } from '../middlewares/validate';
import { loginSchema, registerSchema } from '../validators';

import { authenticate } from '../middlewares/auth';

const router = Router();

router.post('/login', validate(loginSchema), (req, res, next) => authController.login(req, res, next));
router.post('/firebase-login', (req, res, next) => authController.firebaseLogin(req, res, next));
router.post('/register', validate(registerSchema), (req, res, next) => authController.register(req, res, next));
router.post('/refresh-token', (req, res, next) => authController.refreshToken(req, res, next));
router.get('/tenants', authenticate, (req, res, next) => authController.getMyTenants(req, res, next));

export default router;
