<p align="center">
  <h1 align="center">Alumni Tracking System</h1>
  <p align="center">
    <strong>Course project for keeping track of graduates, students and faculty - REST API, server-rendered pages and PostgreSQL</strong>
  </p>
  <p align="center">
    <img src="https://img.shields.io/badge/node.js-22_LTS-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js">
    <img src="https://img.shields.io/badge/express-5-000000?style=flat-square&logo=express&logoColor=white" alt="Express">
    <img src="https://img.shields.io/badge/postgresql-16-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL">
    <img src="https://img.shields.io/badge/docker-compose-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker Compose">
    <img src="https://img.shields.io/badge/openapi-3.0-6BA539?style=flat-square&logo=openapiinitiative&logoColor=white" alt="OpenAPI">
    <img src="https://img.shields.io/badge/version-0.6.0-7a1f2e?style=flat-square" alt="Version">
    <img src="https://img.shields.io/badge/tests-node%3Atest-446255?style=flat-square" alt="Tests">
  </p>
  <p align="center">
    <img src="assets/jobs.png" alt="Alumni Tracking System - job postings" width="820">
  </p>
</p>

---

Alumni Tracking System is a Node.js / Express application that keeps a department's **alumni, students, faculty and administrators** in one place. It exposes a documented **REST API** (Swagger UI included), serves **server-rendered pages** for managing the data in a browser, and stores everything in **PostgreSQL 16**. Configure the database password before starting Compose.

The project was built week by week as course work. It started with an in-memory user API, moved to an MVC structure, then to PostgreSQL with migrations, and finally added relations between tables: job postings and applications.

## Features

- **REST API** - CRUD for users, announcements, job postings and applications, with filters (`?role=`, `?category=`, `?workMode=`, `?status=`, `?search=`) and plain JSON responses
- **MVC with Dual Controllers** - Every resource has an API controller (JSON, `/api/...`) and a web controller (HTML pages); both share one service layer
- **Relational Schema** - `users 1 ──< N job_postings` and `users N >──< M job_postings` through `applications`, with `ON DELETE CASCADE` on every foreign key
- **Nested Routes** - `/api/users/:id/jobs`, `/api/users/:id/applications`, `/api/jobs/:id/applications`; the parent always comes from the URL
- **Duplicate Protection** - One application per user per job, checked in the service *and* by a `UNIQUE` constraint; duplicates return `409 Conflict`
- **Validation Everywhere** - Request bodies are validated in the service layer (400 with per-field details) and repeated as `CHECK` constraints in the database
- **SQL Migrations & Seeding** - Versioned migrations tracked in `schema_migrations` (one transaction per file, advisory lock), idempotent seeds and factories
- **Server-Rendered UI** - EJS pages with live search, filters, statistics and `<dialog>` forms; every action also works **without JavaScript** through plain form posts
- **Burgundy / Off-White Design** - Custom stylesheet with serif headings, square corners on every element, no UI framework and no external assets
- **Swagger Documentation** - Full OpenAPI 3.0 document at `/api/docs`, including schemas, filters and error responses
- **One-Command Startup** - Docker Compose waits for the database healthcheck, then the API migrates, seeds and starts; data lives in a named volume
- **Tested Against Real PostgreSQL** - Integration, model and isolation tests with `node:test` + Supertest on a separate test database

## Architecture

```
┌──────────────────────────────────────────────────────────────┐
│                  Browser / API client                        │
│                                                              │
│   Pages (EJS + app.js)        REST clients / Swagger UI      │
│   /users  /announcements      /api/users   /api/jobs         │
│   /jobs   /applications       /api/docs    ...               │
└──────────────────────────────────────────────────────────────┘
            │ HTML                          │ JSON
            ▼                               ▼
┌──────────────────────────────────────────────────────────────┐
│                    Express 5  (src/app.js)                   │
│           Helmet · CORS · Morgan · JSON / form parsers       │
│                                                              │
│   routes/web                    routes/api                   │
│       ▼                             ▼                        │
│   controllers/web               controllers/api              │
│   render views, form posts      plain JSON responses         │
│       └──────────────┬──────────────┘                        │
│                      ▼                                       │
│   services/   validation, business rules, 404 / 409          │
│                      ▼                                       │
│   models/     parameterized SQL, joins, row mapping          │
│                                                              │
│   middleware/error-handler: HttpError + PG codes → HTTP      │
└──────────────────────────────────────────────────────────────┘
                               │ pg Pool
                               ▼
┌──────────────────────────────────────────────────────────────┐
│                 PostgreSQL 16  (db service)                  │
│   users · announcements · job_postings · applications        │
│   schema_migrations                    volume: pgdata        │
└──────────────────────────────────────────────────────────────┘
```

| Layer | Location | Responsibility |
|:---|:---|:---|
| Routes | `src/routes/api`, `src/routes/web` | Map URLs to controller functions only |
| Controllers (API) | `src/controllers/api` | Read params and body, call a service, send JSON |
| Controllers (web) | `src/controllers/web` | Render EJS views, handle form posts with redirect-after-post |
| Services | `src/services` | Validation, filters, existence checks, unique rules (409) |
| Models | `src/models` | SQL queries, joins, snake_case → camelCase mapping |
| Views | `src/views` | EJS templates with shared partials (header, flash, dialogs) |

Errors are thrown as `HttpError` and formatted in one place. API routes always get JSON, and browser pages get an HTML error page.

## Quick Start

### Prerequisites

- **Docker** with Docker Compose v2
- or **Node.js 22+** and PostgreSQL 16 for running without Docker

### First start

Set `DB_PASSWORD` to a private random value in a new, untracked `.env` file at the repository root. Use the existing database password when reusing a volume. For a local demo, add `SEED_ON_START=true`. Leave it off for an empty installation. The legacy example contains old demo defaults. Use the [configuration table](#configuration) for current settings.

### Run with Docker

```bash
git clone https://github.com/AxelXoket/alumni_tracking.git
cd alumni_tracking
# Set DB_PASSWORD in .env before starting.
docker compose up --build
```

Compose starts PostgreSQL, waits for readiness and starts the API. Migrations finish before the HTTP port opens. Both published ports bind to loopback.

| URL | Description |
|:---|:---|
| http://localhost:3000/home | Home page, also at `/`, with live totals and the endpoint list |
| http://localhost:3000/users | User directory |
| http://localhost:3000/announcements | Announcement board |
| http://localhost:3000/jobs | Job postings |
| http://localhost:3000/applications | Application tracking |
| http://localhost:3000/api/docs | Swagger UI |
| http://localhost:3000/api/health | Health check |

Stop with `docker compose down`. Add `-v` to also delete the database volume.

### Run the API locally

```bash
docker compose up -d db        # or point DB_* at your own PostgreSQL
cd backend
npm ci
npm run dev                    # migrate, listen and restart on file changes
```

| Script | Description |
|:---|:---|
| `npm start` | Migrate and start the server |
| `npm run dev` | Same as start, restarting on file changes |
| `npm run migrate` | Apply pending migrations only |
| `npm run seed` | Load the sample data only (idempotent) |
| `npm run test:browser` | Run responsive and keyboard tests with installed Chrome in headless mode |
| `npm test` | Run the test suite against the test database |

## Accounts

Register as a student or graduate at `/register`. Sign in at `/login`. The browser stores an HttpOnly cookie. Include the form token on writes. JSON clients can send the token from `POST /api/auth/register` or `POST /api/auth/login` as `Authorization: Bearer <token>`. Read the current profile with `GET /api/auth/me`. Use `POST /api/auth/logout` to end all sessions on that account.

Existing records have no default password. A one-time link sets the first password at `/activate` or `POST /api/auth/activate`. Run `npm run first-admin -- <account-uuid>` from `backend` only for a verified account when no active administrator exists.

Passwords use Argon2id. Sessions last eight hours. Production requires an HTTPS `APP_URL` and a private `JWT_SECRET` with at least 32 random bytes. Development creates a temporary secret if absent. Restarting then ends existing sessions.

### Account email

Use `/forgot-password` to activate a record without a password or reset an existing password. Verification and password links expire after one hour. A new request replaces the previous link for that purpose. A password change ends all sessions. Registration reports the mail status separately.

The API accepts `POST /api/auth/forgot-password` with an email and `POST /api/auth/reset-password` with a token and password. Follow `GET /api/auth/verify-email?token=...` to verify an address. Administrators can submit `to`, `subject` and `message` at `POST /api/admin/mail-test` or use the form on `/admin`.

| Setting | Use |
| --- | --- |
| `MAIL_MODE` | Local `capture` by default. Production disables capture. Select `api` or `smtp` for Mailtrap. |
| `MAIL_FROM` | Verified sending address for both external modes |
| `MAILTRAP_TOKEN` | Mailtrap API token |
| `MAILTRAP_USER`, `MAILTRAP_PASSWORD` | [Mailtrap SMTP](https://mailtrap.io/smtp-service/) credentials |

The local inbox keeps the latest 20 messages in process memory. Tests read `app.locals.mail.inbox` directly. For a private local demo, run migrations, open Node in `backend` and enter `const app = require('./src/app')()` then `const server = app.listen(3000, '127.0.0.1')`. Use `app.locals.mail.inbox[0]?.text` in that same terminal to read the newest message. Keep links private. The panel shows only five status summaries. Provider acceptance does not confirm delivery.

## Access rules

Everyone can read public notices and active jobs. The directory requires a session and hides other members' email addresses. Students, graduates and faculty can post jobs and manage their own postings. Faculty can publish announcements and edit only those tied to their account. Administrators manage all notices, including older ones without an account.

Only the applicant can change a cover letter or resume URL and withdraw a pending, reviewing or interview application. Withdrawal retains the record. The job publisher or an administrator can review it. Nobody can decide their own outcome. Applications close after the deadline in Europe/Istanbul and are unavailable for draft or closed jobs.

Administrators manage accounts and permanent application deletion. A separate role operation protects the last active administrator. An administrator cannot delete their own account. Signed-out API calls return 401 for private operations. Web pages redirect to login. Insufficient rights return 403 and mismatched parent records return 404.

## API Endpoints

Responses are plain JSON. Lists are arrays, and their size is also in the `X-Total-Count` header. Single resources are objects. Errors share one shape:

```json
{ "error": "Bad Request", "message": "Validation failed", "details": [{ "field": "email", "message": "email is required" }] }
```

Each failure also includes a status, a safe reason, the HTTP method, a redacted path, an ISO timestamp and a request ID matching the `X-Request-Id` header. Access logs exclude query values and personal path segments. Local errors append to `backend/logs/error.logs`. Production reports them to standard error.

### Campus services

| GET path | Response |
| --- | --- |
| `/api/services/status` | Provider modes and last known states without credentials |
| `/api/services/media-status` | Profile image mode and latest attempt |
| `/api/services/campus-weather` | Beyazıt temperature in °C, wind in km/h, condition and observation time |

Member and administration pages share one [Open-Meteo](https://open-meteo.com/en/docs) request for ten minutes. After a timeout of 2.5 seconds or another failure, the previous timestamp stays visible. The next attempt can run after 30 seconds. Set `CAMPUS_WEATHER=false` to disable requests.

Profile images default to local initials. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` and a comma-separated `AVATAR_SOURCE_HOSTS` list of trusted public image hosts to enable [signed uploads](https://cloudinary.com/documentation/authentication_signatures). Only submit public HTTPS links to PNG, JPEG or WebP files on those hosts. Cloudinary receives the URL. The profile keeps its old image on failure. Only the configured cloud can serve remote avatars.

### Administration

Administrators can read totals, a restricted account list and up to 15 recent error summaries with `GET /api/admin/overview`. Send `PATCH /api/admin/users/:id/role` with a role to change access. Graduation status is tracked separately.

### Diagnostics

Start a development server and run these checks against its local port. The browser route redirects to an HTML page returning 404. The diagnostic endpoints are disabled in production.

```bash
curl -i http://127.0.0.1:3000/api/user
curl -i -X DELETE http://127.0.0.1:3000/api/users
curl -i -H "Content-Type: application/json" -d "{" http://127.0.0.1:3000/api/users
curl -iL -H "Accept: text/html" http://127.0.0.1:3000/missing
curl -i "http://127.0.0.1:3000/api/error-test?status=503"
```

### System

| Endpoint | Description |
|:---|:---|
| `GET /api/health` (also `/health`) | Readiness with database connectivity, 200 when ready or 503 when degraded |
| `GET /api/live` (also `/live`) | Process liveness, uptime and timestamp without a database query |
| `GET /hello` | Plain text greeting. Named greetings and sums support `Accept: text/plain`. |
| `GET /hello/:name` | Greeting for `name` (max 50 characters) |
| `GET /sum/:number1/:number2` | Adds two numbers; `400` if either is not a number |
| `GET /api/docs` · `GET /api/openapi.json` | Swagger UI · raw OpenAPI document. Aliases at `/api/swagger` and `/api/swagger.json`. |

### Users

| Endpoint | Description | Errors |
|:---|:---|:---|
| `GET /api/users` | List users (`?role=`, `?search=`) | 400 |
| `POST /api/users` | Create: `name`, `email` (unique), `role`, `department`, `graduationYear` | 400, 409 |
| `GET /api/users/:id` | Get one user | 404 |
| `PUT /api/users/:id` | Replace (all required fields) | 400, 404, 409 |
| `PATCH /api/users/:id` | Update some fields | 400, 404, 409 |
| `DELETE /api/users/:id` | Delete (cascades to their jobs and applications) | 404 |

### Announcements

| Endpoint | Description | Errors |
|:---|:---|:---|
| `GET /api/announcements` | List, newest first (`?category=`, `?priority=`, `?search=`) | 400 |
| `POST /api/announcements` | Create: `title`, `content`, `category`, `priority`, `author` | 400 |
| `GET` · `PUT` · `PATCH` · `DELETE /api/announcements/:id` | Read, replace, update, delete | 400, 404 |

### Job postings (one-to-many)

| Endpoint | Description | Errors |
|:---|:---|:---|
| `GET /api/users/:id/jobs` | Jobs posted by the user | 404 |
| `POST /api/users/:id/jobs` | Publish under the account in the URL after checking its identity | 400, 404 |
| `GET /api/jobs` | List, newest first (`?userId=`, `?workMode=`, `?search=`) | 400 |
| `POST /api/jobs` | Use the session account. Administrators may select another publisher | 400, 404 |
| `GET` · `PUT` · `PATCH` · `DELETE /api/jobs/:id` | Read, replace, update, delete (cascades to applications) | 400, 404 |

### Applications (many-to-many)

| Endpoint | Description | Errors |
|:---|:---|:---|
| `GET /api/jobs/:id/applications` | Applications received by the job | 404 |
| `POST /api/jobs/:id/applications` | Apply with the current account, optional `coverLetter` and `resumeUrl` | 400, 404, **409** |
| `GET /api/users/:id/applications` | Applications sent by the user | 404 |
| `GET /api/applications` | Combine `userId`, `jobPostingId` and `status` filters | 400 |
| `POST /api/applications` | Apply as the current account with `jobPostingId` in the body | 400, 404, **409** |
| `GET /api/applications/:id` | Get one application | 404 |
| `PUT` · `PATCH /api/applications/:id` | Replace or edit the cover letter, HTTPS resume URL and status, including `withdrawn` | 400, 404 |
| `DELETE /api/applications/:id` | Delete the application | 404 |

Application routes also accept the prefixes `/api/users/:candidateId`, `/api/jobs/:jobId` and `/api/users/:posterId/jobs/:jobId` before `/applications`. Each prefix supports list, create and all four detail methods. The nested job detail at `/api/users/:posterId/jobs/:jobId` supports the same methods as the root job detail. An invalid UUID returns 400 and a mismatched parent returns 404. Send `Prefer: return=minimal` for an empty 204 on deletion. The default is a 200 JSON response.

A second application by the same user to the same job returns 409 with these fields and the error metadata above.

```json
{ "error": "Conflict", "message": "User has already applied for this job posting" }
```

### Examples

```bash
# create a user
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Zeynep Arslan","email":"zeynep@alumni.example.edu","graduationYear":2021}'

# Elif posts a job (poster taken from the URL)
curl -X POST http://localhost:3000/api/users/6f1c2a8e-3b7d-4c51-9a2e-0d4f8b6c1e01/jobs \
  -H "Content-Type: application/json" \
  -d '{"title":"QA Engineer","company":"Galata Software","workMode":"remote"}'

# Mert applies - sending the same request twice returns 409
curl -X POST http://localhost:3000/api/jobs/<jobId>/applications \
  -H "Content-Type: application/json" \
  -d '{"userId":"6f1c2a8e-3b7d-4c51-9a2e-0d4f8b6c1e02","coverLetter":"Final-year student, keen on testing."}'
```

## Pages

| Page | Description |
|:---|:---|
| `/home` · `/about` | Landing page with the endpoint list · tech stack and request flow |
| `/users` · `/users/:id` | Directory with role statistics, search, role filter, create / edit / delete; profile page |
| `/announcements` · `/announcements/:id` | Card board with category / priority filters and badges; detail page |
| `/jobs` · `/jobs/:id` | Job board with work-mode / type filters, post and apply dialogs; job page with its applications |
| `/dashboard` | My job and application counts, recent notices and profile shortcuts |
| `/profile` | Edit personal details and check email verification |
| `/my-jobs`, `/my-applications` | My postings in every state and applications I submitted |
| `/announcements?mine=1` | Notices published by the signed-in faculty member or administrator |
| `/admin` | Campus totals, role changes, job moderation and recent errors |
| `/applications` | Tracking table with per-status statistics, status changes and withdraw |

<p align="center">
  <img src="assets/users.png" alt="Users page" width="400">
  <img src="assets/announcements.png" alt="Announcements page" width="400">
  <img src="assets/applications.png" alt="Applications page" width="400">
</p>

The lists are rendered on the server, so every page works with JavaScript turned off: forms post to the page routes, and the controller redirects back with `?status=...` or `?error=...` (redirect-after-post). With JavaScript on, `public/js/app.js` adds the following on top, driven only by `data-*` attributes:

- forms open in `<dialog>` windows and are sent to the JSON API
- rows and cards are filtered while you type
- errors such as the 409 message are shown inside the form

## Database

PostgreSQL 16 stores all data. The full design is in the **[Data Design Document (ddd.md)](ddd.md)**: tables, constraints, indexes, cascade rules, ER diagram, and the migration and seed strategy.

| Table | Key points |
|:---|:---|
| `users` | UUID key, case-insensitive unique `email`, `role` check, `updated_at` trigger |
| `announcements` | Category / priority checks, content length check, indexed by `created_at DESC` |
| `job_postings` | `user_id` → `users` (**1:N**, cascade), work mode / employment type checks |
| `applications` | `user_id` → `users`, `job_posting_id` → `job_postings` (**N:M join**, cascade), `UNIQUE (user_id, job_posting_id)` |

| Migration | Content |
|:---|:---|
| `001_create_users_and_announcements.sql` | `set_updated_at()` trigger function, users, announcements |
| `002_create_job_postings_and_applications.sql` | job_postings, applications, foreign keys, cascades, indexes |
| `003_expand_records.sql` | Notice dates and publishers, job status and details, application withdrawal and resume URL |
| `004_accounts.sql` | Profile extensions, authentication and single-use account links |

Sample data comes from `db/seeds/*.sql` (users, announcements) and from the **factories** in `db/factories/` (job postings, applications). The factories also provide `build()` / `create()` helpers for the tests. All seeding is idempotent (`ON CONFLICT DO NOTHING`).

## Testing

```bash
cd backend
npm ci
npm test
```

Each run starts a disposable PostgreSQL 16 cluster on a random loopback port. Install development dependencies, including the optional platform binary. Run as a regular user. The runner rejects inherited database settings and does not load the application environment file. Each connection checks the server, port, role, database and run identifier before use. Test files run serially and reload sample data between cases.

| Suite | Tests | Covers |
|:---|:---:|:---|
| `system.test.js` | 19 | Health, hello, sum, pages, static files, Swagger, 404 handling |
| `users.api.test.js` | 20 | User CRUD, filters, validation, malformed JSON, 409 on duplicate email |
| `user.model.test.js` | 11 | SQL model, row mapping, trigger, unique index |
| `users.web.test.js` | 10 | Pages, escaping, form fallbacks |
| `announcements.api.test.js` | 16 | Announcement CRUD, filters, validation |
| `announcements.web.test.js` | 10 | Model, board and detail pages, form fallbacks |
| `jobs.api.test.js` | 14 | Factory, nested routes, path-only poster, cascade from users |
| `jobs.web.test.js` | 8 | Job board, detail page, post / apply / delete forms |
| `applications.api.test.js` | 11 | Apply, 409 body, concurrent duplicate requests, status changes, cascades |
| `applications.web.test.js` | 5 | Tracking page, form fallbacks, duplicate message |
| `isolation.test.js` | 5 | Database identity, ports, TCP, DNS and UDP |
| `errors.test.js` | 9 | Private data, request IDs, diagnostics and error reporting |
| `records.test.js` | 4 | Job limits, combined filters, notice attribution and application decisions |
| `upgrade.test.js` | 1 | Rollback, concurrent migration and preservation of older rows |
| `relations.test.js` | 4 | Parent checks, query intersections, content negotiation and OpenAPI |
| `pages.test.js` | 4 | Counts, editors, linked views and server filters |
| `auth.test.js` | 6 | Registration, activation, sessions, form protection and first administrator |
| `access.test.js` | 6 | Roles, private records, publication rights, withdrawal and concurrent administrator changes |
| **Total** | **163** | |

Browser checks run separately. See [brand.md](brand.md) for the project identity and [DESIGN.md](DESIGN.md) for layout and interactions.

## Project Structure

```
alumni_tracking/
├── docker-compose.yml                # db (PostgreSQL 16) + api, pgdata volume, healthcheck
├── .env.example                      # legacy demo example
├── ddd.md                            # data design document
├── assets/                           # README screenshots
└── backend/
    ├── Dockerfile                    # two-stage node:22-alpine image, runs as non-root "node"
    ├── package.json
    ├── public/
    │   ├── css/main.css              # burgundy / off-white theme, square corners
    │   └── js/app.js                 # dialogs, API form submits, live filters
    ├── src/
    │   ├── index.js                  # migrate → optional seed → listen, graceful shutdown
    │   ├── app.js                    # Express app: Helmet, CORS, Morgan, parsers, routes
    │   ├── config/index.js           # environment settings
    │   ├── controllers/
    │   │   ├── api/                  # system, user, announcement, job, application (JSON)
    │   │   └── web/                  # page, user, announcement, job, application (HTML)
    │   ├── db/
    │   │   ├── pool.js               # pg connection pool + ping
    │   │   ├── migrate.js            # migration runner (schema_migrations, advisory lock)
    │   │   ├── seed.js               # SQL seeds, then factories
    │   │   ├── migrations/           # 001_..., 002_..., 003_...
    │   │   ├── seeds/                # sample users and announcements
    │   │   └── factories/            # job posting and application factories
    │   ├── docs/openapi.js           # OpenAPI 3.0 document
    │   ├── lib/                      # HttpError, JSON replies, validator, SQL + form helpers
    │   ├── middleware/               # 404 and error handlers
    │   ├── models/                   # user, announcement, job-posting, application
    │   ├── routes/
    │   │   ├── api/                  # /api/* and the JSON utility endpoints
    │   │   └── web/                  # browser pages
    │   ├── services/                 # validation and business rules
    │   └── views/                    # partials/, users/, announcements/, jobs/, applications/
    └── tests/                        # node:test + Supertest suites, helpers/database.js
```

## Configuration

Keep credentials in the environment or an ignored root `.env`. See [account email](#account-email) and [campus services](#campus-services) for optional integrations.

| Variable | Default | Description |
|:---|:---|:---|
| `NODE_ENV` | `development` | Runtime mode |
| `PORT` | `3000` | Port the API listens on |
| `HOST` | `0.0.0.0` | Interface to bind |
| `APP_NAME` | `Alumni Tracking System` | Name shown in pages and responses |
| `APP_PORT` | `3000` | Host port published by Compose |
| `DB_HOST` | `localhost` (`db` in Docker) | PostgreSQL host |
| `DB_PORT` | `5432` | PostgreSQL port |
| `DB_USER` | `alumni_app` | PostgreSQL user |
| `DB_PASSWORD` | Required for DB settings | PostgreSQL password |
| `DB_NAME` | `alumni_tracking` | Database name |
| `DB_EXTERNAL_PORT` | `5432` | Host port published for PostgreSQL |
| `SEED_ON_START` | `false` | Load demo rows only in development when set to `true` |
| `DATABASE_URL` | Unset | PostgreSQL URL with verified TLS, takes priority over individual DB settings |
| `DB_SSL`, `DB_CA` | Unset | Enable verified TLS with `true` or supply a trusted CA in PEM format |
| `APP_URL` | Local HTTP origin | Public HTTPS origin in production |
| `JWT_SECRET` | Temporary in development | Private random value of at least 32 bytes in production |
| `TRUST_PROXY` | Off | Comma-separated proxy IP addresses or subnets trusted by Express |

### Deployment templates

The [Render blueprint](render.yaml) defines a Node 22 service and PostgreSQL 16. Deployment requires an HTTPS `APP_URL` and the database's **external** hostname in `DB_HOST`. Render's internal connection uses self-signed certificates. This configuration verifies the server certificate. Restrict database access to the service's outbound addresses. Configure mail before activating the first administrator. See [Render database connections](https://render.com/docs/postgresql-creating-connecting) and [node-postgres TLS](https://node-postgres.com/features/ssl).

For Coolify, select the root Compose file, set `NODE_ENV=production`, `DB_PASSWORD`, `APP_URL` and `JWT_SECRET`, and route the HTTPS domain to the API container on port 3000. Keep the PostgreSQL volume attached. Only trust the [actual reverse proxy](https://expressjs.com/en/guide/behind-proxies.html). Confirm `/api/health` before routing traffic. Keep a tested backup before migrating.

These files describe intended settings. No public deployment is recorded here.

## Weekly Progress

- [x] **Weeks 1-3** - Express setup, health / hello / sum endpoints, home and about pages, Docker Compose, in-memory user CRUD, Swagger docs
- [x] **Week 4 (in class)** - MVC refactor: `UserModel`, separate API and web controllers, `/users` page
- [x] **Week 4 (homework)** - Announcements with the same MVC pattern and an `/announcements` board
- [x] **Week 5** - PostgreSQL persistence, SQL migrations, seeds, `pgdata` volume, [ddd.md](ddd.md)
- [x] **Week 6 (in class)** - Job postings (1:N) and applications (N:M), nested routes, 409 on duplicate application, factory seeding
- [x] **Week 6 (homework)** - Pages for job postings and applications
- [x] Plain JSON responses, burgundy / off-white redesign, dependency audit clean

---

<p align="center">
  <sub>Built as course work - from an in-memory API to a relational, tested, one-command stack.</sub>
</p>
