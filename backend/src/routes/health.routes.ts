import { Router } from 'express';
import { getHealth, getReady } from '../controllers/health.controller.js';

export const healthRouter: Router = Router();

healthRouter.get('/health', getHealth);
healthRouter.get('/ready', getReady);
