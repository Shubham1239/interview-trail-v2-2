import { Router } from 'express';
import { register, login, refresh, me, logout } from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.post('/register', register);
router.post('/login', login);
router.post('/refresh', refresh); // [REFRESH TOKEN] no requireAuth: it is used when the access token is expired
router.get('/me', requireAuth, me);
router.post('/logout', logout); // [REFRESH TOKEN] requireAuth removed, logout works even with an expired access token

export default router;
