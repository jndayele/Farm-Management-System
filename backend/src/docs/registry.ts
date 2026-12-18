import {
  extendZodWithOpenApi,
  OpenAPIRegistry,
  type RouteConfig,
} from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

extendZodWithOpenApi(z);

export const openApiRegistry = new OpenAPIRegistry();

export function registerRoute(config: RouteConfig): void {
  openApiRegistry.registerPath(config);
}
