import type { Express } from 'express';
import { API_PREFIX } from '../constants/app.js';
import { healthRouter } from './health.routes.js';
import { apiV1Router } from './v1.routes.js';

export { apiV1Router };

export function registerRoutes(app: Express): void {
  app.use(healthRouter);
  app.use(API_PREFIX, apiV1Router);
}
