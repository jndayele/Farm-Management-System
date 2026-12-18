import type { Express, Request, Response } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { getEnv } from './env.js';
import { generateOpenApiDocument } from './openapi.js';

export function mountSwagger(app: Express): void {
  if (!getEnv().SWAGGER_ENABLED) {
    return;
  }

  const document = generateOpenApiDocument();

  app.get('/api/docs.json', (_req: Request, res: Response) => {
    res.status(200).json(document);
  });

  const swaggerCsp = helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        frameAncestors: ["'none'"],
      },
    },
    hsts: false,
  });

  app.use('/api/docs', swaggerCsp, swaggerUi.serve, swaggerUi.setup(document));
}
