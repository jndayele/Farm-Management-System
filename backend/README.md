# farm-management-api

Multi-tenant REST API for the Farm Management System, built with Node.js 22, TypeScript (strict ESM), Express 5, PostgreSQL + Prisma 7, Zod, Pino, and OpenAPI 3.1 (with pg-boss and Socket.IO added in later phases). All monetary values default to Ghana Cedis (`GH₵` / `GHS`) and the default timezone is `Africa/Accra`.

## Prerequisites

- Node.js 22 LTS (`>=22`, see `.nvmrc`)
- npm
- Docker Desktop (or Docker Engine with Compose) for local PostgreSQL 17

## Quick Start

```bash
git clone <repo-url>
cd Farm-Management-System/backend
npm ci
npm run db:up
cp .env.example .env
npm run dev
```

The API listens on `http://localhost:4000` by default.

## API Documentation

When `SWAGGER_ENABLED=true` (default in `development` and `test`; `false` in `production`):

- **Swagger UI**: `http://localhost:4000/api/docs`
- **OpenAPI 3.1 JSON**: `http://localhost:4000/api/docs.json`

The OpenAPI specification is generated directly from Zod schemas in `src/docs/` (single source of truth). When `SWAGGER_ENABLED=false`, both endpoints return `404`.

## Local Database

Local PostgreSQL 17 runs via Docker Compose (`docker-compose.yml`) and automatically initializes two databases owned by user `farm`:

- `farm_dev` — local development database
- `farm_test` — integration test database (created by `docker/initdb/01-create-test-db.sql`)

For the schema ERD, constraint catalogue, seeding behavior, and money/rounding rules, see [docs/DATABASE.md](docs/DATABASE.md).

```bash
# Start PostgreSQL in the background
npm run db:up

# Confirm the container is healthy
docker ps

# Confirm both databases exist
docker exec farm_db psql -U farm -l

# Stop PostgreSQL (keeps the farm_pgdata volume)
npm run db:down
```

## Running the API

1. Start PostgreSQL: `npm run db:up`
2. Copy `.env.example` to `.env` (never commit `.env`).
3. Start in development mode (default port `4000`):
   ```bash
   npm run dev
   ```
4. Or build and run the compiled production output:
   ```bash
   npm run build
   npm start
   ```

### Health and Readiness Endpoints

- `GET /health` — **Liveness probe**: returns `200` with `{ status: "ok", uptimeSeconds }` as long as the Node process is alive (no database call). Use this only for basic process liveness.
- `GET /ready` — **Readiness probe** (use this as **Render's Health Check Path**): verifies database connectivity (`SELECT 1`) and returns `200` when ready or `503 SERVICE_UNAVAILABLE` if the database is unreachable or the server is shutting down, so Render stops routing traffic during deploys and outages.
- `GET /api/v1` — Versioned API root returning service name, version, status, and timestamp.

## Scripts

| Script                      | Description                                                      |
| --------------------------- | ---------------------------------------------------------------- |
| `npm run dev`               | Start the development server with `tsx watch`                    |
| `npm run build`             | Compile TypeScript into `dist/`                                  |
| `npm start`                 | Run the compiled server from `dist/server.js`                    |
| `npm run typecheck`         | Run strict TypeScript type-checking without emitting files       |
| `npm run lint`              | Lint the codebase with ESLint                                    |
| `npm run lint:fix`          | Lint and automatically fix issues with ESLint                    |
| `npm run format`            | Format files with Prettier                                       |
| `npm run format:check`      | Verify formatting with Prettier                                  |
| `npm test`                  | Run all tests with Vitest                                        |
| `npm run test:unit`         | Run unit tests (no database required)                            |
| `npm run test:integration`  | Run integration tests (requires `farm_test` database)            |
| `npm run test:e2e`          | Run end-to-end tests                                             |
| `npm run test:coverage`     | Run tests with V8 coverage thresholds (80% minimum)              |
| `npm run audit`             | Run `npm audit` at high severity level                           |
| `npm run check`             | Run typecheck, lint, format check, and coverage tests            |
| `npm run db:up`             | Start local PostgreSQL container via Docker Compose              |
| `npm run db:down`           | Stop local PostgreSQL container                                  |
| `npm run db:generate`       | Generate Prisma Client                                           |
| `npm run db:migrate:dev`    | Run Prisma development migrations                                |
| `npm run db:migrate:deploy` | Apply Prisma migrations in production/CI                         |
| `npm run db:studio`         | Open Prisma Studio                                               |
| `npm run db:seed`           | Idempotently seed the empty demo farm and default reference data |

## Environment Variables

Copy `.env.example` to `.env` before running locally. Node.js 22 loads `.env` natively via `--env-file=.env` (used by `npm run dev` and `npm start`).

| Variable                     | Default                                  | Required    | Purpose                                                                                     |
| ---------------------------- | ---------------------------------------- | ----------- | ------------------------------------------------------------------------------------------- |
| `NODE_ENV`                   | `development`                            | No          | Runtime environment (`development`, `test`, `production`)                                   |
| `PORT`                       | `4000`                                   | No          | HTTP port the server listens on                                                             |
| `APP_URL`                    | `http://localhost:4000`                  | No          | Public base URL of the API                                                                  |
| `FRONTEND_URL`               | `http://localhost:5173`                  | No          | Public frontend URL used to build email links (HTTPS or localhost in prod)                  |
| `CORS_ORIGINS`               | `http://localhost:5173`                  | No          | Comma-separated allowed CORS origins (no `*` and HTTPS only except localhost in prod)       |
| `TRUST_PROXY`                | `0`                                      | No          | Number of trusted reverse proxies (`1` recommended in production)                           |
| `DATABASE_URL`               | —                                        | Yes         | PostgreSQL connection string (`postgresql://` or `postgres://`)                             |
| `LOG_LEVEL`                  | `info`                                   | No          | Pino log level (`fatal`..`trace`, `silent`); defaults to `silent` in `test` unless unset    |
| `TZ`                         | `Africa/Accra`                           | No          | Default timezone                                                                            |
| `JWT_ACCESS_SECRET`          | —                                        | Yes         | Access token signing secret (min 32 chars, differs from refresh, no `change-me` in prod)    |
| `JWT_REFRESH_SECRET`         | —                                        | Yes         | Refresh token signing secret (min 32 chars, differs from access, no `change-me` in prod)    |
| `ACCESS_TOKEN_TTL_MINUTES`   | `15`                                     | No          | Access token lifetime in minutes                                                            |
| `REFRESH_TOKEN_TTL_DAYS`     | `7`                                      | No          | Refresh token lifetime in days                                                              |
| `PASSWORD_RESET_TTL_MINUTES` | `60`                                     | No          | Password reset token lifetime in minutes (range 5–1440)                                     |
| `INVITATION_TTL_DAYS`        | `7`                                      | No          | Invitation token lifetime in days (range 1–30)                                              |
| `LOGIN_MAX_FAILED_ATTEMPTS`  | `5`                                      | No          | Max failed login attempts before account lock (range 3–20)                                  |
| `LOGIN_LOCK_MINUTES`         | `15`                                     | No          | Account lock duration in minutes after failed logins (range 1–1440)                         |
| `COOKIE_DOMAIN`              | —                                        | No          | Optional cookie domain for auth cookies                                                     |
| `COOKIE_SECURE`              | `true` in production, `false` otherwise  | No          | `Secure` cookie attribute (must be `true` in production)                                    |
| `COOKIE_SAMESITE`            | `lax`                                    | No          | `SameSite` cookie attribute (`lax`, `strict`, `none`); `none` requires `COOKIE_SECURE=true` |
| `RATE_LIMIT_WINDOW_MS`       | `900000`                                 | No          | Global rate-limit window in milliseconds                                                    |
| `RATE_LIMIT_MAX`             | `300`                                    | No          | Max general requests per IP per window                                                      |
| `AUTH_RATE_LIMIT_MAX`        | `10`                                     | No          | Max auth requests per IP per window                                                         |
| `ARGON2_MEMORY_KIB`          | `19456`                                  | No          | Argon2id memory cost in KiB (min 19456 in production)                                       |
| `ARGON2_TIME_COST`           | `2`                                      | No          | Argon2id iterations (min 2 in production)                                                   |
| `ARGON2_PARALLELISM`         | `1`                                      | No          | Argon2id parallelism degree                                                                 |
| `EMAIL_PROVIDER`             | `console`                                | No          | Email delivery provider (`console`, `resend`, `brevo`; not `console` in production)         |
| `EMAIL_API_KEY`              | —                                        | Conditional | Required when `EMAIL_PROVIDER` is not `console`                                             |
| `EMAIL_FROM`                 | `Farm Management <no-reply@example.com>` | No          | Default `From` address for outgoing emails                                                  |
| `RUN_WORKER_IN_PROCESS`      | `false`                                  | No          | Run background job worker inside the API process                                            |
| `SWAGGER_ENABLED`            | `false` in production, `true` otherwise  | No          | Enable Swagger UI documentation                                                             |
| `REDIS_URL`                  | —                                        | No          | Optional Redis URL reserved for future Socket.IO adapter                                    |

## Email

Outbound email is sent over each provider's HTTP API (never SMTP) using Node's built-in `fetch`, through the provider-based email service in `src/services/email/`.

| `EMAIL_PROVIDER` | Description                                                                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `console`        | Development default. Logs the recipient, subject, and plain-text body to the Pino development log; prints the body only when `NODE_ENV` is not `production`.                                      |
| `resend`         | Sends via the [Resend](https://resend.com) HTTP API (`https://api.resend.com/emails`). Create an API key in the Resend dashboard under **API Keys** and set `EMAIL_API_KEY`.                      |
| `brevo`          | Sends via the [Brevo](https://www.brevo.com) transactional email API (`https://api.brevo.com/v3/smtp/email`). Create an API key in Brevo under **SMTP & API → API Keys** and set `EMAIL_API_KEY`. |

`EMAIL_FROM` accepts either a bare address (`no-reply@example.com`) or a display name format (`Farm Management <no-reply@example.com>`). Password reset and invitation links are built from `FRONTEND_URL` (trailing slashes are normalized).

Production must use a real provider (`resend` or `brevo`) with a valid `EMAIL_API_KEY`; environment validation rejects `console` in production. Email links point to `FRONTEND_URL`, so configure it to the public frontend URL before going live.

## Response Format and Errors

All API responses use a consistent JSON envelope:

- **Success**: `{ "success": true, "data": ..., "meta"?: { ... } }`
- **Error**: `{ "success": false, "error": { "code": "...", "message": "...", "details"?: [{ "path"?: "...", "message": "..." }], "requestId": "..." } }`

| Code                  | HTTP Status | Meaning                                          |
| --------------------- | ----------- | ------------------------------------------------ |
| `BAD_REQUEST`         | 400         | Malformed JSON or invalid request syntax         |
| `UNAUTHORIZED`        | 401         | Missing, expired, or invalid authentication      |
| `FORBIDDEN`           | 403         | Authenticated user lacks required permission     |
| `NOT_FOUND`           | 404         | Route or requested resource does not exist       |
| `CONFLICT`            | 409         | Resource state or uniqueness conflict            |
| `PAYLOAD_TOO_LARGE`   | 413         | Request body exceeds allowed size limit          |
| `VALIDATION_ERROR`    | 422         | Request body, query, or params failed validation |
| `RATE_LIMITED`        | 429         | Too many requests in the current window          |
| `INTERNAL_ERROR`      | 500         | Unexpected server error (no internals leaked)    |
| `SERVICE_UNAVAILABLE` | 503         | Upstream dependency or service unavailable       |

## Testing

Tests run with **Vitest** and **Supertest**, with V8 coverage thresholds enforced at **80%** across lines, functions, branches, and statements.

- **Unit tests** (`npm run test:unit`): Fast, isolated tests under `tests/unit/` with mocked external dependencies. No running database is required.
- **Integration tests** (`npm run test:integration`): HTTP and database tests under `tests/integration/` running against the real `farm_test` PostgreSQL database (`npm run db:up`).
- **End-to-end tests** (`npm run test:e2e`): Full workflow tests under `tests/e2e/`.
- **Full verification** (`npm run check`): Runs `typecheck`, `lint`, `format:check`, and `test:coverage`.

## Architecture Notes

- **Layered design**: `routes -> controllers -> services -> Prisma`. Controllers stay thin (extract validated inputs, call a service, send response); business logic lives exclusively in services; services never import Express.
- **Multi-tenancy & RBAC**: Tenant isolation and role-based access control arrive in Phases 2 (Prisma schema) and 3 (cookie-based JWT auth & authorization middleware).
- **Background jobs**: Uses PostgreSQL-backed **pg-boss** rather than Redis, keeping infrastructure minimal.
- **Real-time**: **Socket.IO** will be added in a later phase (with `REDIS_URL` reserved for optional horizontal scaling).
- **Contributor guide**: See [docs/CONVENTIONS.md](docs/CONVENTIONS.md) before adding new modules.

## Folder Structure

```text
backend/
├── docker/initdb/         # PostgreSQL initialization scripts (creates farm_test)
├── docs/                  # Contributor conventions and architecture docs
├── prisma/                # Prisma schema, migrations, and seed scripts
├── src/
│   ├── config/            # Env validation, Pino logger, Prisma client, OpenAPI & Swagger
│   ├── constants/         # App, auth cookie, and error code constants
│   ├── controllers/       # Thin Express route handlers (no business logic)
│   ├── docs/              # OpenAPI registry, shared schemas, and per-feature route docs
│   ├── jobs/              # Background job definitions and handlers (pg-boss)
│   ├── middlewares/       # Request ID, validation, 404, error handler, auth/RBAC
│   ├── routes/            # Express routers (root health + versioned /api/v1)
│   ├── services/          # Business logic and Prisma data access (Express-free)
│   ├── types/             # TypeScript global/module type augmentations
│   ├── utils/             # Pure helpers (errors, response, pagination, sanitize, shutdown)
│   ├── validators/        # Reusable and per-feature Zod schemas
│   ├── websockets/        # Socket.IO handlers (added in later phase)
│   ├── app.ts             # Express application factory (createApp)
│   └── server.ts          # Process bootstrap and graceful shutdown wiring
├── tests/
│   ├── e2e/               # End-to-end tests
│   ├── integration/       # Supertest + real PostgreSQL integration tests
│   ├── setup/             # Vitest global test environment defaults
│   └── unit/              # Isolated unit tests mirroring src/
├── docker-compose.yml
├── eslint.config.js
├── package.json
├── prisma.config.mjs
├── tsconfig.build.json
├── tsconfig.json
└── vitest.config.ts
```

## Authentication API

Authentication uses HTTP-only cookies only (`fms_access` scoped to `/`, `fms_refresh` scoped to `/api/v1/auth`). The double-submit CSRF cookie (`fms_csrf`, readable by JavaScript) is also returned in JSON bodies (`csrfToken`) so cross-site frontends can attach it as the `X-CSRF-Token` header on unsafe authenticated requests.

| Method | Path                           | Auth          | Purpose                                                            |
| ------ | ------------------------------ | ------------- | ------------------------------------------------------------------ |
| `POST` | `/api/v1/auth/register`        | Public        | Atomically create a farm, its `OWNER`, and default setup data      |
| `POST` | `/api/v1/auth/login`           | Public        | Authenticate with email/password (locks after repeated failures)   |
| `GET`  | `/api/v1/auth/me`              | Cookie        | Return current user, farm, role permissions, and `csrfToken`       |
| `POST` | `/api/v1/auth/logout`          | Optional      | Revoke the refresh token family (if present) and clear all cookies |
| `POST` | `/api/v1/auth/refresh`         | Cookie + CSRF | Rotate refresh cookie and issue a fresh access cookie and CSRF     |
| `POST` | `/api/v1/auth/logout-all`      | Cookie + CSRF | Revoke every refresh token family for the user and clear cookies   |
| `POST` | `/api/v1/auth/change-password` | Cookie + CSRF | Change password, revoke other sessions, keep current session live  |
| `POST` | `/api/v1/auth/forgot-password` | Public        | Request a single-use password reset email (generic `202` response) |
| `POST` | `/api/v1/auth/reset-password`  | Public        | Reset password with single-use token and revoke all sessions       |

After `LOGIN_MAX_FAILED_ATTEMPTS` consecutive failed logins (default `5`), the account is locked for `LOGIN_LOCK_MINUTES` minutes (default `15`) and returns `429 RATE_LIMITED`. Unknown email, wrong password, and inactive account all return the same generic `401` (`"Invalid email or password"`).

### Quick Reference (`curl` cookie jar)

```bash
BASE="http://localhost:4000/api/v1"

# 1. Register a farm + owner (saves cookies to jar.txt)
curl -i -c jar.txt -X POST "$BASE/auth/register" \
  -H "Content-Type: application/json" \
  -d '{
    "farmName": "Accra Valley Farm",
    "firstName": "Ama",
    "lastName": "Mensah",
    "email": "ama@accrafarms.example",
    "region": "Greater Accra",
    "password": "SavannaHarvest2026!"
  }'

# 2. Fetch current user, farm, permissions, and csrfToken
curl -i -b jar.txt "$BASE/auth/me"

# 3. Log out (revokes refresh token family and clears cookies)
curl -i -c jar.txt -b jar.txt -X POST "$BASE/auth/logout"

# 4. Log in again
curl -i -c jar.txt -X POST "$BASE/auth/login" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "ama@accrafarms.example",
    "password": "SavannaHarvest2026!"
  }'

# 5. Confirm active session again
curl -i -b jar.txt "$BASE/auth/me"

# 6. Refresh the session (send X-CSRF-Token matching the fms_csrf cookie / csrfToken JSON field)
CSRF_TOKEN=$(awk '$6 == "fms_csrf" { print $7 }' jar.txt)
curl -i -c jar.txt -b jar.txt -X POST "$BASE/auth/refresh" \
  -H "X-CSRF-Token: $CSRF_TOKEN"
```

### Password Reset Flow

- `POST /api/v1/auth/forgot-password` always returns `202` with `{ "message": "If an account exists for that email, a reset link has been sent." }` (60-second per-user cooldown; email sent asynchronously).
- In local development with `EMAIL_PROVIDER=console`, the full reset link is printed in the API server log by `email-console-provider`.
- `POST /api/v1/auth/reset-password` accepts `{ "token", "newPassword" }`. Tokens are single-use, stored only as SHA-256 hashes, expire after `PASSWORD_RESET_TTL_MINUTES`, revoke all active refresh token families, clear lockout counters, and do not log the user in. Invalid, expired, reused, or inactive-user tokens all return `400` (`"Invalid or expired reset link"`).

```bash
# Request reset link (in development, copy the token from the server log)
curl -i -X POST "$BASE/auth/forgot-password" \
  -H "Content-Type: application/json" \
  -d '{ "email": "ama@accrafarms.example" }'

# Complete reset (single-use; does not set cookies)
curl -i -X POST "$BASE/auth/reset-password" \
  -H "Content-Type: application/json" \
  -d '{ "token": "<token-from-log>", "newPassword": "GoldenCocoaSeason2027!" }'
```
