import { TEST_DATABASE_URL } from './testConfig.js';

process.env['NODE_ENV'] ??= 'test';
process.env['DATABASE_URL'] ??= TEST_DATABASE_URL;
process.env['JWT_ACCESS_SECRET'] ??= 'test-access-secret-key-at-least-32-characters-long';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-secret-key-at-least-32-characters-long';
process.env['CORS_ORIGINS'] ??= 'http://localhost:5173';
process.env['LOG_LEVEL'] ??= 'silent';
process.env['ARGON2_MEMORY_KIB'] ??= '4096';
process.env['ARGON2_TIME_COST'] ??= '1';
process.env['ARGON2_PARALLELISM'] ??= '1';
process.env['RATE_LIMIT_MAX'] ??= '100000';
process.env['AUTH_RATE_LIMIT_MAX'] ??= '100000';
