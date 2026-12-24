import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type Request } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { getEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { mountSwagger } from './config/swagger.js';
import { originCheck } from './middlewares/csrf.js';
import { errorHandlerMiddleware } from './middlewares/errorHandler.js';
import { notFoundMiddleware } from './middlewares/notFound.js';
import { createGlobalRateLimiter } from './middlewares/rateLimit.js';
import { requestIdMiddleware } from './middlewares/requestId.js';
import { registerRoutes } from './routes/index.js';

export function createApp(): Express {
  const env = getEnv();
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(requestIdMiddleware);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as Request).id,
      customLogLevel: (req, res, err) => {
        if (err || res.statusCode >= 500) {
          return 'error';
        }
        if (res.statusCode >= 400) {
          return 'warn';
        }
        if (req.url === '/health') {
          return 'silent';
        }
        return 'info';
      },
    }),
  );

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      hsts: env.NODE_ENV === 'production' ? {} : false,
    }),
  );

  const allowedOrigins = new Set(env.CORS_ORIGINS);
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, false);
          return;
        }
        callback(null, allowedOrigins.has(origin));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'X-CSRF-Token'],
      exposedHeaders: ['X-Request-Id'],
      maxAge: 600,
      optionsSuccessStatus: 204,
    }),
  );

  app.use(createGlobalRateLimiter());
  app.use(originCheck);

  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser());

  registerRoutes(app);
  mountSwagger(app);

  app.use(notFoundMiddleware);
  app.use(errorHandlerMiddleware);

  return app;
}
