import { readFileSync } from 'node:fs';
import { Router, type Request, type Response } from 'express';
import { APP_NAME } from '../constants/app.js';
import { sendSuccess } from '../utils/response.js';
import { authRouter } from './auth.routes.js';

interface PackageJson {
  version?: string;
}

const packageJsonUrl = new URL('../../package.json', import.meta.url);
const parsedPackage = JSON.parse(readFileSync(packageJsonUrl, 'utf8')) as PackageJson;
const APP_VERSION = parsedPackage.version ?? '0.0.0';

export const apiV1Router: Router = Router();

apiV1Router.get('/', (_req: Request, res: Response) => {
  sendSuccess(res, {
    name: APP_NAME,
    version: APP_VERSION,
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

apiV1Router.use('/auth', authRouter);
