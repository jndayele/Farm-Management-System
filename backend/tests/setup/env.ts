process.env['NODE_ENV'] ??= 'test';
process.env['DATABASE_URL'] ??= 'postgresql://farm:farm@localhost:5432/farm_test';
process.env['JWT_ACCESS_SECRET'] ??= 'test-access-secret-key-at-least-32-characters-long';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-secret-key-at-least-32-characters-long';
process.env['CORS_ORIGINS'] ??= 'http://localhost:5173';
process.env['LOG_LEVEL'] ??= 'silent';
