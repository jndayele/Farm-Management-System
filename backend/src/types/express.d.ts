export {};

declare global {
  namespace Express {
    interface Request {
      id: string;
      validated?: {
        body?: unknown;
        query?: unknown;
        params?: unknown;
      };
    }
  }
}
