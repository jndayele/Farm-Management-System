import type { Request } from 'express';

const MAX_USER_AGENT_LENGTH = 255;

export interface RequestContext {
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

export function getRequestContext(req: Request): RequestContext {
  const context: RequestContext = {
    ipAddress: req.ip,
  };

  const requestId: unknown = req.id;
  if (typeof requestId === 'string') {
    context.requestId = requestId;
  }

  const userAgent = req.header('user-agent');
  if (userAgent !== undefined) {
    context.userAgent = userAgent.slice(0, MAX_USER_AGENT_LENGTH);
  }

  return context;
}
