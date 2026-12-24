# Backend Contributor Conventions

Follow these conventions when adding features to `farm-management-api`.

## How to Add a Module

Complete every item in order for each new domain module (for example `inventory`):

1. **Validator** (`src/validators/<feature>.validator.ts`): Define Zod schemas for `body`, `query`, and `params` using helpers from `src/validators/common.ts` and `src/utils/pagination.ts`.
2. **Service** (`src/services/<feature>.service.ts`): Implement all business logic and Prisma queries. Never import `express` in a service.
3. **Controller** (`src/controllers/<feature>.controller.ts`): Keep controllers thin — read validated inputs via `getValidated()`, call the service, and return responses with `sendSuccess`, `sendCreated`, or `sendNoContent`.
4. **Route** (`src/routes/<feature>.routes.ts`): Wire auth/RBAC middleware, `validate(...)`, and controller handlers, then mount the router on `apiV1Router` in `src/routes/v1.routes.ts`.
5. **OpenAPI Docs** (`src/docs/<feature>.docs.ts`): Register every endpoint with `registerRoute()` using the module's Zod schemas and import the file in `src/config/openapi.ts`.
6. **Tests**: Add unit tests in `tests/unit/` and integration tests in `tests/integration/`.
7. **Documentation**: Verify `/api/docs` renders the new endpoints with examples and update `README.md` if new env vars or scripts were added.

## Naming Conventions

- **Files**: `<feature>.<type>.ts` (for example `inventory.validator.ts`, `inventory.service.ts`, `inventory.controller.ts`, `inventory.routes.ts`, `inventory.docs.ts`).
- **Imports**: ESM relative imports with explicit `.js` extensions (no path aliases).
- **Types**: Strict TypeScript with zero `any`; use `unknown` and explicit narrowing.

## Engineering Rules

- **No business logic in controllers**: Controllers only bridge HTTP and services.
- **Always validate inputs**: Every endpoint accepting `body`, `query`, or `params` must use the `validate()` middleware and read parsed values via `getValidated<T>(req, target)`. Never assign back onto `req.query` (read-only getter in Express 5).
- **Never return raw Prisma errors**: Throw `AppError` subclasses (`NotFoundError`, `ConflictError`, `BadRequestError`, etc.) or let `errorHandlerMiddleware` normalize known Prisma errors (`P2002`, `P2025`). Never leak stack traces, SQL, or column names.
- **Money and quantity types**: Validate money with `moneySchema` (non-negative, max 2 decimals, default currency `GHS` / GH₵) and quantities with `quantitySchema` (positive, max 3 decimals). Map monetary values to Prisma `Decimal` in the persistence layer.
- **Every endpoint documented**: Never hand-write OpenAPI JSON/YAML; register routes from Zod schemas in `src/docs/`.
- **Standard error responses required**: Every Swagger route registration in `src/docs/` must spread `...standardErrorResponses` from `src/docs/common.ts` into its `responses` object (adding any endpoint-specific status codes like `503` alongside it).
- **Comprehensive endpoint tests**: Every feature endpoint must be tested for:
  - Success path
  - Validation failure (`422`)
  - Authentication failure (`401`)
  - Permission / tenant authorization failure (`403`)

## Data access rule

All service code reading or writing tenant tables must use `tenantDb(farmId)` from `src/config/tenantDatabase.ts`. Never import `getPrisma()` in services for tenant data. `tenantDb` automatically scopes queries to the farm, hides soft-deleted rows by default, blocks append-only mutations and disallowed hard deletes, and blocks raw SQL. `includeDeleted` is reserved for admin or audit flows. Nested writes are not rewritten and rely on the database's composite foreign keys for cross-tenant protection. See the "Tenant-scoped client" section in `docs/DATABASE.md` for the full behavior and blocked operation list.

## Data access rule, part 2

ESLint enforces the tenant data access rule with `no-restricted-imports` on `src/**/*.ts`. Importing any path ending in `config/database.js` fails lint with:

> Use tenantDb(farmId) for tenant data. getPrisma() is allowed only for pre-authentication lookups and infrastructure

Only infrastructure and pre-authentication code is exempt from this rule:

- `src/config/**`
- `src/services/auth/**`
- `src/services/audit.service.ts`
- `src/services/health.service.ts`
- `src/middlewares/authenticate.ts`
- `src/server.ts`
- `src/jobs/**`

All other application code must access tenant tables through `tenantDb(farmId)`.

## Auditing

Use `recordAudit` and `recordAuditSafe` from `src/services/audit.service.ts` with actions from `src/constants/auditActions.ts`. Actions that must be audited include anything touching stock, expenses, sales, users, permissions, or overrides.

- Call `recordAudit` inside the same database transaction as the business write so an audit failure rolls the business action back. `recordAudit` throws on failure and accepts a tenant transaction client.
- Call `recordAuditSafe` for security events such as failed logins, where an audit failure must not block the response. It logs the error at error level without payload values and never throws.
- Never put secrets in audit payloads. `before`, `after`, and `metadata` are redacted automatically for keys containing `password`, `token`, `secret`, `apikey`, `authorization`, or `cookie`, and oversize payloads are replaced with a truncation marker, but callers must still avoid logging or returning credentials, tokens, hashes, or API keys.

## Tokens and cookies

- **Access token**: short-lived HS256 JWT (`ACCESS_TOKEN_TTL_MINUTES`, default 15 minutes) carrying identity claims only, sent in the `fms_access` cookie (`httpOnly`, path `/`).
- **Refresh token**: opaque random string stored only as a SHA-256 hash (`REFRESH_TOKEN_TTL_DAYS`, default 7 days), sent in the `fms_refresh` cookie (`httpOnly`, path `/api/v1/auth`). Every use rotates it to a new token in the same family; replaying an already-used token after a 10-second grace window revokes the whole family.
- **CSRF token**: double-submit token in the non-`httpOnly` `fms_csrf` cookie (path `/`, same lifetime as the refresh token), sent back in the `X-CSRF-Token` header and compared with the cookie.
- **Cookie attributes**: all auth cookies use `COOKIE_SECURE`, `COOKIE_SAMESITE`, and `COOKIE_DOMAIN` when set; clearing uses the same path, domain, SameSite and Secure attributes so browsers remove them.

## Protecting a route

Standard middleware chains for authenticated routes:

- **Authenticated read**: `authenticate` → `requirePermission(...)` (or `requireAnyPermission(...)`) → `validate(...)` → controller.
- **Authenticated unsafe method**: `authenticate` → `csrfProtection` → `requirePermission(...)` (or `requireAnyPermission(...)`) → `validate(...)` → controller.
- **Authenticated route without a specific permission** (for example `GET /auth/me`): `authenticate` → controller.
- **Unsafe authenticated route without a specific permission** (for example logout): `authenticate` → `csrfProtection` → controller.

Rules:

- `authenticate` must run before `requirePermission` and `requireAnyPermission`; the database role is authoritative on every request.
- `csrfProtection` is applied per route group after `authenticate` on routes with unsafe methods; it is not applied globally on safe methods.
- `originCheck` and the global rate limiter are applied globally in `src/app.ts`; do not re-apply them per route.
- **Public endpoint rule**: a route is public only if it is explicitly documented as public (for example an endpoint marked `security: []` in its OpenAPI registration). Every other route must be protected with `authenticate` and the appropriate permission middleware. Never rely on obscurity or an undocumented assumption that a route is public.
