import type { Request, Response } from 'express';
import { getLiveness, getReadiness } from '../services/health.service.js';
import { ServiceUnavailableError } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';

export function getHealth(_req: Request, res: Response): void {
  sendSuccess(res, getLiveness());
}

export async function getReady(_req: Request, res: Response): Promise<void> {
  const readiness = await getReadiness();
  if (readiness.status !== 'ready') {
    throw new ServiceUnavailableError('Service is not ready');
  }

  sendSuccess(res, readiness);
}
