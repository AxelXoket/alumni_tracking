# Data Design Document (DDD)

**Alumni Tracking System - database design, persistence and relations (weeks 5-6)**

← Back to the [README](README.md)

| | |
| --- | --- |
| Database | PostgreSQL 16 (`postgres:16-alpine` container) |
| Access from Node.js | `pg` connection pool (`backend/src/db/pool.js`) |
| Schema changes | Plain SQL migrations in `backend/src/db/migrations/` |
| Sample data | Idempotent SQL seeds in `backend/src/db/seeds/` + factories in `backend/src/db/factories/` |
| Persistence | Named Docker volume `pgdata` |

## Contents

1. [Purpose](#1-purpose)
2. [Infrastructure and persistence](#2-infrastructure-and-persistence)
3. [Entities](#3-entities)
4. [Conventions and constraints](#4-conventions-and-constraints)
5. [Indexes](#5-indexes)
6. [Relations and the ER diagram](#6-relations-and-the-er-diagram)
7. [Migrations](#7-migrations)
8. [Seed data](#8-seed-data)
9. [Configuration](#9-configuration)
10. [How the application uses the database](#10-how-the-application-uses-the-database)

---

## 1. Purpose

In weeks 3 and 4 users and announcements lived in memory, so every restart
lost all changes. Week 5 moves both models to PostgreSQL. This document
records how the data is stored: the tables and their rules, the indexes and
why they exist, and how the schema is created and kept up to date.

The models kept their public methods (`findAll`, `findById`, `create`,
`update`, `delete`, ...), so the services, controllers and views did not have
to change when the storage changed.

Week 6 adds the first relations between tables. Users post **job postings**
(one-to-many). Users also **apply** to job postings through the
`applications` table, which turns the users-jobs relation into a
many-to-many relation with its own data (status, cover letter).

## 2. Infrastructure and persistence

```yaml
services:
  db:
    image: postgres:16-alpine
    volumes:
      - pgdata:/var/lib/postgresql/data   # data survives container rebuilds
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
  api:
    depends_on:
      db:
        condition: service_healthy        # API starts only when the DB accepts connections

volumes:
  pgdata:
```

- **Named volume `pgdata`.** PostgreSQL keeps its files in
  `/var/lib/postgresql/data`, which is mounted from a Docker-managed volume.
  `docker compose down` and `docker compose up --build` keep the data; only
  `docker compose down -v` deletes it.
- **Start order.** The `db` service reports healthy only after `pg_isready`
  succeeds. The `api` service waits for that, then migrates before listening.
  Example data requires an explicit development setting.
- **Network.** Compose puts both services on the project's default network.
  The API reaches the database by its service name, `db`. Port 5432 is also
  published on loopback (`DB_EXTERNAL_PORT`) for tools such as `psql`.
  Tests start a separate PostgreSQL process on a random port.

## 3. Entities

### 3.1 `users`

People known to the system: graduates, current students, faculty members
and administrators.

| Column | Type | Null | Default | Rules |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | no | `gen_random_uuid()` | primary key |
| `name` | `varchar(120)` | no | | at least 2 non-blank characters |
| `email` | `varchar(255)` | no | | unique, case-insensitive (`lower(email)` index) |
| `role` | `varchar(20)` | no | `'alumni'` | one of `alumni`, `student`, `faculty`, `admin` |
| `department` | `varchar(150)` | yes | | |
| `company`, `job_title` | `varchar(150)` | yes | | professional profile |
| `bio` | `text` | yes | | at most 2000 characters |
| `avatar_url` | `varchar(500)` | yes | | validated image location |
| `is_alumni` | `boolean` | yes | | missing legacy values follow the original role until first edit |
| `graduation_year` | `smallint` | yes | | between 1950 and 2100 |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | refreshed by trigger |
| `password_hash` | `text` | yes | | Argon2id, null until activation |
| `email_verified` | `boolean` | no | false | reset on address change |
| `session_version` | `integer` | no | 0 | increases on logout, email, password or role change |

Only public profile columns are mapped to user objects. Authentication reads credentials separately.
`account_links` stores a digest, user UUID, purpose (activate, verify, reset), address at issue time, expiry and consumption time. Deleting a user removes these links. A replacement invalidates earlier links for the same purpose. The application never stores the readable key in the database.

### 3.2 `announcements`

Notices published to the community.

| Column | Type | Null | Default | Rules |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | no | `gen_random_uuid()` | primary key |
| `title` | `varchar(200)` | no | | 2-200 characters after trimming |
| `content` | `text` | no | `''` | 0-5000 characters |
| `category` | `varchar(20)` | no | `general` | one of `general`, `academic`, `career`, `event` |
| `priority` | `varchar(10)` | no | `'normal'` | one of `low`, `normal`, `high` |
| `publisher_id` | `uuid` | yes | | references `users.id` with `ON DELETE SET NULL` |
| `publication_date` | `date` | yes | | falls back to the original creation date in Istanbul |
| `author` | `varchar(100)` | no | `Alumni Office` | free text: a person or an office |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | refreshed by trigger |

The display byline is independent of the account link. A faculty member edits only notices linked to their account. Administrators manage unlinked notices. Existing bylines are never matched to names. Deleting a person leaves the notice intact.

### 3.3 `job_postings` (week 6)

A job or internship shared by a user, usually an alumnus or a faculty member.

| Column | Type | Null | Default | Rules |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | no | `gen_random_uuid()` | primary key |
| `user_id` | `uuid` | no | | **FK → `users.id`, `ON DELETE CASCADE`** (the poster) |
| `title` | `varchar(150)` | no | | new and changed titles use 1-120 characters. Preserve longer historical titles |
| `company` | `varchar(150)` | no | | at least one non-blank character |
| `city` | `varchar(100)` | yes | | display falls back to location |
| `requirements` | `text` | yes | | at most 5000 characters |
| `salary` | `varchar(100)` | yes | | compensation description |
| `contact_email` | `varchar(255)` | yes | | explicit contact address |
| `application_deadline` | `date` | yes | | inclusive in Istanbul |
| `status` | `varchar(10)` | no | `active` | `active`, `closed`, `draft` |
| `location` | `varchar(150)` | yes | | |
| `work_mode` | `varchar(10)` | no | `'onsite'` | one of `onsite`, `hybrid`, `remote` |
| `employment_type` | `varchar(20)` | no | `'full_time'` | one of `full_time`, `part_time`, `internship`, `contract` |
| `description` | `text` | yes | | up to 5000 characters |
| `created_at` / `updated_at` | `timestamptz` | no | `now()` | `updated_at` refreshed by trigger |

### 3.4 `applications` (week 6, join entity)

A user's application to a job posting.

| Column | Type | Null | Default | Rules |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | no | `gen_random_uuid()` | primary key |
| `user_id` | `uuid` | no | | **FK → `users.id`, `ON DELETE CASCADE`** (the candidate) |
| `job_posting_id` | `uuid` | no | | **FK → `job_postings.id`, `ON DELETE CASCADE`** |
| `status` | `varchar(20)` | no | `'applied'` | one of `applied`, `reviewing`, `interview`, `accepted`, `rejected`, `withdrawn` |
| `resume_url` | `varchar(500)` | yes | | HTTPS resume location |
| `cover_letter` | `text` | yes | | up to 2000 characters |
| `created_at` / `updated_at` | `timestamptz` | no | `now()` | `updated_at` refreshed by trigger |
| | | | | **`UNIQUE (user_id, job_posting_id)`**, constraint `applications_user_job_uq` |

## 4. Conventions and constraints

- **UUID primary keys.** Ids are generated by the database
  (`gen_random_uuid()`, built into PostgreSQL 13+). They can be exposed in
  URLs without revealing how many rows exist.
- **`snake_case` columns, `camelCase` JSON.** The models map
  `graduation_year` → `graduationYear`, `created_at` → `createdAt`, and so
  on. API clients never see column names.
- **`timestamptz` everywhere.** Times are stored in UTC and returned as
  ISO 8601 strings.
- **`updated_at` is the database's job.** The `set_updated_at()` trigger
  function runs `BEFORE UPDATE` on both tables. The application never sets
  it by hand.
- **Validation in two places.** The service layer validates every request
  and returns readable `400` / `409` errors. `CHECK` constraints and the
  unique index repeat the important rules, so bad data cannot get in through
  another path (for example `psql`, or two requests racing each other).
  If a constraint fires anyway, the error handler maps the PostgreSQL error
  code to an HTTP status:

  | PostgreSQL code | Meaning | HTTP |
  | --- | --- | --- |
  | `23505` | unique violation | 409 |
  | `23514` | check violation | 400 |
  | `22P02` | invalid input syntax | 400 |

- **Malformed IDs** return 400. An otherwise valid UUID with no matching
  record returns 404 for an authorized request.

### 4.1 Referential integrity and cascades (week 6)

```text
users ──(ON DELETE CASCADE)──► job_postings ──(ON DELETE CASCADE)──► applications
  └─────────────────────────(ON DELETE CASCADE)──────────────────────────┘
```

| When this is deleted | These are deleted too | Why |
| --- | --- | --- |
| a user | the jobs they posted, the applications they sent, and every application to their jobs | dependent records require a valid account |
| a job posting | its applications | applications only exist for a job |
| an application | nothing | withdrawal keeps the row and changes its status |

The API never has to clean up by hand. One `DELETE` lets PostgreSQL remove
the dependent rows in the same transaction.

### 4.2 One application per user per job → `409 Conflict`

The rule "a user can apply to the same job only once" is enforced twice:

1. **Service check.** Before inserting, `application.service` looks for an
   existing `(user_id, job_posting_id)` pair. If one exists it answers
   `409 Conflict` with the body:

   ```json
   { "error": "Conflict", "message": "User has already applied for this job posting" }
   ```

2. **Database constraint.** `UNIQUE (user_id, job_posting_id)`. If two
   identical requests arrive at the same moment, both can pass step 1, but
   only one `INSERT` succeeds. The other fails with PostgreSQL error `23505`,
   which the service converts to the same `409` body. A test sends two
   parallel requests to cover this race.

## 5. Indexes

| Index | Table | Columns | Used by |
| --- | --- | --- | --- |
| `users_pkey` | users | `id` | lookups by id |
| `users_email_lower_uq` | users | `lower(email)` (unique) | duplicate-email check and login-style lookups; enforces case-insensitive uniqueness |
| `users_role_idx` | users | `role` | `GET /api/users?role=...`, role statistics |
| `announcements_publisher_idx` | announcements | `publisher_id` | account notices |
| `announcements_pkey` | announcements | `id` | lookups by id |
| `announcements_created_at_idx` | announcements | `created_at DESC` | the board, which always lists newest first |
| `announcements_category_created_idx` | announcements | `category, created_at DESC` | `?category=` filter, already in display order |
| `job_postings_user_id_idx` | job_postings | `user_id` | `GET /api/users/:id/jobs`; also speeds up the cascade when a user is deleted (PostgreSQL does not index foreign keys on its own) |
| `job_postings_created_at_idx` | job_postings | `created_at DESC` | the job list, newest first |
| `applications_user_job_uq` | applications | `user_id, job_posting_id` (unique) | the duplicate rule; its leading column also serves `GET /api/users/:id/applications` |
| `applications_job_posting_id_idx` | applications | `job_posting_id` | `GET /api/jobs/:id/applications`, application counts per job, cascade from jobs |
| `applications_status_idx` | applications | `status` | `?status=` filter and status statistics |

Free-text search (`?search=`) uses `ILIKE '%term%'`, which cannot use a
B-tree index. At the current data size a sequential scan is fine. If the
tables grow, a `pg_trgm` GIN index is the next step.

## 6. Relations and the ER diagram

| Relation | Type | Implemented by | API |
| --- | --- | --- | --- |
| user → announcements | optional one-to-many | `announcements.publisher_id` | `GET /api/announcements` |
| user → job postings | one-to-many | `job_postings.user_id` | `GET/POST /api/users/:id/jobs` |
| users ↔ job postings | many-to-many | `applications` (join entity with `status`, `cover_letter`) | `GET/POST /api/jobs/:id/applications`, `GET /api/users/:id/applications` |

In nested routes the parent id always comes from the URL. For example,
`POST /api/users/:id/jobs` uses the path as the publisher. Conflicting body
identifiers return 400. Publishing without permission returns 403.

```mermaid
erDiagram
    USERS ||--o{ ACCOUNT_LINKS : "receives"
    USERS |o--o{ ANNOUNCEMENTS : "publishes"
    USERS ||--o{ JOB_POSTINGS : "posts"
    USERS ||--o{ APPLICATIONS : "sends"
    JOB_POSTINGS ||--o{ APPLICATIONS : "receives"

    USERS {
        uuid id PK
        varchar name
        varchar email UK
        varchar role
        varchar department
        boolean is_alumni
        varchar company
        varchar job_title
        text bio
        text password_hash
        boolean email_verified
        integer session_version
        varchar avatar_url
        smallint graduation_year
        timestamptz created_at
        timestamptz updated_at
    }
    ACCOUNT_LINKS {
        text digest PK
        uuid user_id FK
        text purpose
        varchar email
        timestamptz expires_at
        timestamptz consumed_at
    }
    JOB_POSTINGS {
        uuid id PK
        uuid user_id FK
        varchar title
        varchar company
        varchar location
        varchar city
        text requirements
        varchar salary
        varchar contact_email
        date application_deadline
        varchar status
        varchar work_mode
        varchar employment_type
        text description
        timestamptz created_at
        timestamptz updated_at
    }
    APPLICATIONS {
        uuid id PK
        uuid user_id FK
        uuid job_posting_id FK
        varchar status
        text cover_letter
        varchar resume_url
        timestamptz created_at
        timestamptz updated_at
    }
    ANNOUNCEMENTS {
        uuid id PK
        varchar title
        text content
        varchar category
        varchar priority
        varchar author
        uuid publisher_id FK
        date publication_date
        timestamptz created_at
        timestamptz updated_at
    }
```

Unlinked notices remain readable. See section 3.2 for the publication rules.

## 7. Migrations

- Files live in `backend/src/db/migrations/` and are named
  `NNN_description.sql`. They run in name order.
- `backend/src/db/migrate.js` records each applied file in the
  `schema_migrations` table (`name`, `applied_at`). Files already listed
  there are skipped, so running the migrator again is always safe.
- Each file runs inside its own transaction. If any statement fails, the
  whole file is rolled back, nothing is recorded, and the app does not start.
- A PostgreSQL advisory lock stops two instances from migrating at the same
  time.
- Migrations run automatically on every start. They can also be run by hand
  with `npm run migrate`.
- An applied migration is never edited. A schema change means a new file.

| File | Content |
| --- | --- |
| `001_create_users_and_announcements.sql` | `set_updated_at()` trigger function, `users`, `announcements`, their constraints, indexes and triggers |
| `002_create_job_postings_and_applications.sql` | `job_postings` (FK to users), `applications` (FKs to users and job_postings, unique pair), cascades, indexes, triggers |
| `003_expand_records.sql` | Notice publishers and dates, job lifecycle, resume URLs, withdrawal and lossless title validation |
| `004_accounts.sql` | Profiles, alumni status and sign-in details |

## 8. Seed data

Seeding runs in two steps (`backend/src/db/seed.js`):

1. **SQL seed files.** `seeds/001_users_and_announcements.sql` inserts 4
   users (one per role) and 4 announcements (one per category), with fixed
   ids so the README examples and the tests can refer to them.
2. **Factories** (week 6). They run after the SQL seeds because they need
   users.
   - `factories/job-posting.factory.js` inserts 4 sample job postings. Each
     is assigned to an existing user, preferring alumni and faculty, so the
     factory never hard-codes user ids. It also exposes `build(overrides)`
     (plain data, no database) and `create(overrides)` (insert and return),
     which the tests use to create jobs.
   - `factories/application.factory.js` inserts 3 sample applications from
     a student to those jobs, skipping any job the student posted. It has
     the same `build` / `create` helpers.

Local seed inserts use `ON CONFLICT DO NOTHING`. Seeding fills an empty database and
never overwrites rows changed through the app. Automatic seeding requires development mode and
`SEED_ON_START=true`. Run `npm run seed` manually for a local demo.

The separate [one-time demo import](README.md#demo-data) runs after schema updates. The same advisory lock serializes concurrent starts. The inserts and the `demo.sql` entry in `schema_migrations` commit together. The import generates new IDs and links only rows from that batch.

## 9. Configuration

See [database settings](README.md#configuration). The database URL uses verified TLS.
Compose stores PostgreSQL data in the named `pgdata` volume.

## 10. How the application uses the database

```text
controller ──► service ──► model ──► pg Pool ──► PostgreSQL
                              │
                              └─ parameterized SQL ($1, $2, ...) only;
                                 user input is never concatenated into SQL
```

- One shared `pg.Pool` (max 10 connections) is created the first time it is
  needed, and is closed on `SIGINT` / `SIGTERM`.
- Updates build their `SET` list only from known columns, so a request body
  cannot change `id` or `created_at`.
- Job and application reads `JOIN` the related tables, so each job carries a
  `postedBy` summary and each application carries `candidate` and `job`
  summaries. The pages can show names without extra requests.
- The tests run against a new disposable database per run. They migrate
  it, then truncate (`TRUNCATE users, announcements CASCADE`, which also
  empties the dependent tables) and reload examples for fixtures that need them.

← Back to the [README](README.md)
