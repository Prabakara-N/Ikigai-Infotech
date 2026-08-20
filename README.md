# Proof Desk

A review queue for customer testimonials. Customers submit a testimonial through a public
form; a reviewer works through the queue and approves or rejects each one; approved
testimonials become a browsable library for use in decks and on the website.

Built for the High Advocacy assignment. Node.js · TypeScript · Next.js · MySQL · Tailwind ·
shadcn/ui.

---

## Running it locally

**Requirements:** Node 20+ and a MySQL 8 instance. Nothing else — no Docker, no Redis.

```bash
# 1. install
npm install

# 2. configure — DATABASE_URL is the only value you must set
cp .env.example .env
#    then edit .env, e.g.
#    DATABASE_URL=mysql://root:root@127.0.0.1:3306/proofdesk
#    TEST_DATABASE_URL=mysql://root:root@127.0.0.1:3306/proofdesk_test

# 3. create the schemas (once, in mysql)
#    CREATE DATABASE proofdesk      CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
#    CREATE DATABASE proofdesk_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

# 4. create the tables
npm run migrate

# 5. load 20,000 fake submissions (~4 seconds)
npm run seed

# 6. run the app and the background worker together
npm run dev:all
```

Then open **http://localhost:3000**.

The worker is a separate process. `npm run dev:all` runs both; if you prefer separate
terminals, use `npm run dev` and `npm run worker`. **Bulk actions will not complete unless
the worker is running** — that is by design, not a bug: the API only enqueues the job.

### Signing in

There is no real login, per the brief. Two fixed users, switched with the toggle in the
top-right:

| User | What they can do |
|---|---|
| **Reviewer** — `reviewer@proofdesk.test` | The review queue: filter, sort, decide, bulk-act |
| **Viewer** — `viewer@proofdesk.test` | Approved testimonials only. Cannot change anything |

No password. The session is a signed cookie so the role cannot be edited by hand.

### Deploying (single service)

Locally the app is two processes — the web server and the worker (`npm run dev:all`). For a
one-service host (e.g. a free tier that won't allow a separate worker), `npm start` runs
both in one container: it migrates, then launches `next start` and the worker side by side
(`scripts/start.mjs`). If either exits, the process exits so the platform restarts a clean
pair.

Set two variables on the service — `DATABASE_URL` and `SESSION_SECRET` — then seed once from
the host's shell with `npm run seed`. Under real load these should be split back into two
services (web and worker) so they scale and restart independently; combining them is a
free-tier accommodation, not the target architecture.

### Other commands

```bash
npm run seed -- --count 200000   # the 10x dataset used for the numbers below
npm test                         # 21 tests (needs TEST_DATABASE_URL + npm run migrate:test)
npm run migrate:test             # create tables in the test schema
./scripts/verify-authz.sh        # asserts the viewer cannot mutate anything (server must be running)
```

---

## Stack, and why

Mandated by the brief: **Node.js · TypeScript · MySQL · React · Tailwind · shadcn/ui**.

Everything else was a choice, so here is the reasoning:

| Choice | Why | What I rejected |
|---|---|---|
| **Next.js 16 (App Router)** | One repo, one install. The queue is server-rendered so the first paint already has rows — this matters on the slow connection the brief says you will test on. Route handlers are still a plain HTTP API you can curl. | A Vite SPA plus a separate API server. Cleaner separation, but ~half a day of setup and it gives up SSR. |
| **Raw SQL via `mysql2`** | The interesting parts of this app *are* SQL: composite index design, chunked keyset updates, `FOR UPDATE`, FULLTEXT. An ORM would have hidden exactly the thing being assessed, and I would have dropped to raw SQL for the bulk worker anyway. | Drizzle and Prisma. I installed Drizzle at the start, wrote the first migration by hand to control the index order and `CHECK` constraints, found I never reached for the ORM, and uninstalled it. Migrations are plain `.sql` files with the reasoning in comments. |
| **Zod** | One schema shared by the browser form and the API route, so client and server validation cannot drift. The server always re-validates. | Hand-rolled validators. |
| **TanStack Query** | `keepPreviousData` means paging never blanks the table, and polling bulk-job progress is three lines. | Plain `useEffect` fetching, which would have meant rebuilding caching badly. |
| **Plain shadcn `Table`** | The table needs sorting, selection and ~8 columns. All of that is a few dozen lines against the URL state that already exists. | TanStack Table — also installed, also uninstalled. It earns its keep with column resizing, grouping and virtualisation; none of which this screen has. |
| **MySQL job table, no Redis/BullMQ** | The `bulk_actions` row must exist anyway to render progress, so a Redis queue would put the same state in two places, free to disagree. It also lets enqueue commit in the same transaction as everything else. And it means MySQL is the only thing you have to run. | BullMQ + Redis. Worth it past ~2 workers or when sub-second pickup matters — see the 10x section. |
| **No Docker** | One dependency (MySQL 8) and one config value (`DATABASE_URL`). Nothing to build or pull. | A compose file. Convenient if you already use Docker, another thing to debug if you do not. |

## Data model

Four tables. The full DDL, with the reasoning inline, is in
[`migrations/001_init.sql`](migrations/001_init.sql).

### `submissions`
One row per testimonial. Customer details are stored inline rather than in a separate
`customers` table. Status is a column (`pending` / `approved` / `rejected`).

Indexes are derived backwards from the queries the queue actually runs, not guessed:

| Index | Serves |
|---|---|
| `(status, submitted_at, id)` | default view: a status tab, newest first |
| `(status, rating, id)` | sort by rating within a tab |
| `(status, type, submitted_at, id)` | type filter, still date-ordered |
| `(status, customer_name, id)` | sort by name |
| `(customer_email)` | email lookup / search |
| `FULLTEXT(customer_name, company, body)` | text search |

**Every `ORDER BY` in the application ends in `id`.** Rating has five distinct values
across 20,000 rows, so ties are the norm — and MySQL gives no stable order within a tie.
Without the tie-break, rows silently duplicate and vanish between pages. It looks fine on
page one, which is exactly why it would have survived to submission.

### `submission_events`
Append-only audit log. Written in the *same transaction* as every status change, so the
denormalised `status` column and the history cannot drift apart. Stores `from_status`,
which is what would make a bulk undo possible.

### `notifications`
A transactional outbox. When a decision is made, the notification row is inserted in the
same transaction — so "approved but never notified" is not a reachable state. The worker
picks up pending rows and logs a structured line (no real email provider, per the brief).

### `bulk_actions`
The job record *and* the progress read-model: filter snapshot, exclusions, `max_id`
boundary, resume cursor, counts, status, idempotency key.

### The decision I am least sure about

**Storing `status` as a column on `submissions`, with a separate append-only event log —
rather than deriving status from the event log alone (event sourcing).**

The alternative was a pure event log with status computed from it. I dropped it because
the queue's entire job is *filter, sort and paginate on current status* across tens of
thousands of rows. Deriving that per query needs a materialised projection anyway — so
event sourcing would have meant building this exact column underneath it, plus the
machinery to keep it fresh. That is more moving parts for a benefit this app never cashes
in.

What it costs me: two sources of truth that can disagree if any write path forgets to
write the log. I have mitigated it by funnelling every status change through one service
(`src/server/services/review.ts` and `src/worker/processBulk.ts`) and writing both in a
single transaction — and there is a test asserting `processed == events == notifications`.
But it is a discipline, not a guarantee, and a future contributor could bypass it. Event
sourcing would have made that structurally impossible.

**Runner-up:** customer details are denormalised onto each submission. If one person
submits five times and changes job title, older rows keep the old title. I decided that is
correct — a testimonial is a point-in-time artefact and should quote the role they held
when they said it — but it is a real trade-off, and it makes "all submissions by this
person" a string match on email rather than a foreign key.

---

## The bulk action

This is the heart of the assignment, so it is worth being explicit.

A reviewer filters the queue and acts on **everything that matches** — often tens of
thousands of rows. The naive approach fails badly:

```sql
-- what NOT to do
UPDATE submissions SET status='approved' WHERE id IN (18432 ids);
```

That means shipping 18,432 ids to the browser and back (hundreds of KB over the slow
connection you will test on), risking `max_allowed_packet`, holding one enormous
transaction that locks rows and blocks every other reviewer, and hanging an HTTP request
long enough that it times out with the reviewer having no idea what happened.

**What this app does instead:**

1. **The request carries the filter, not the ids.** The POST body is ~120 bytes whether it
   affects 5 rows or 20,000:
   ```json
   { "action": "approve",
     "filter": { "status": "pending", "type": "video" },
     "excludedIds": [],
     "idempotencyKey": "…" }
   ```
   `excludedIds` covers "select all, except these few" and is capped at 1,000.

2. **The API responds `202 Accepted` immediately** with a job id. It never waits on rows.

3. **A worker processes it in keyset-iterated chunks of 1,000**, each chunk one
   transaction that updates the rows, writes the audit events and inserts the
   notifications together. Keyset (`id > cursor`), not `OFFSET` — `OFFSET` would re-scan
   every processed row on each chunk and turn the job quadratic.

4. **The client polls for progress** and shows a live bar. Polling rather than SSE: one
   less thing to break behind a proxy, and it degrades gracefully on a slow link.

The **same filter-building function** (`src/server/repos/filterSql.ts`) serves the list,
the count and the bulk worker. Two implementations would be free to drift, and that bug
would be silent and destructive.

**Measured:** 12,074 rows approved in **2.4 s**, and 120,162 rows in **20.5 s**
(5,851 rows/second) — each producing exactly one audit event and one notification per row,
with the request body at 122 bytes either way.

---

## Edge cases handled

**Concurrency and failure**
- *Another reviewer decides a row mid-job* — the chunk query re-checks `status <> target`,
  so their decision survives. The difference is reported honestly in the UI
  ("18,430 approved · 2 skipped (already decided)"), not hidden.
- *Submissions arriving during a long job* — a `max_id` snapshot taken at enqueue means
  rows created afterwards are left alone. The reviewer never saw them, so they are not
  swept into a decision.
- *Worker crash mid-job* — `cursor_id` is committed with each chunk, so a restart resumes
  exactly where it stopped. No rows processed twice, none skipped.
- *A dead worker holding a job* — jobs carry a lease; an expired lease makes the job
  reclaimable instead of stuck in `running` forever.
- *Double-submitted request on a flaky connection* — a unique `idempotency_key` returns
  the existing job instead of running it again.
- *Cancellation* — checked between chunks, so a cancelled job leaves a consistent, fully
  audited partial result rather than a half-rolled-back mess.

**Queue behaviour**
- Ties in the sort column (tie-break on `id`, above).
- Filtering to zero results shows a *different* empty state from "there is nothing here at
  all", with a one-click clear.
- Navigating past the last page recovers with a message instead of a blank table.
- Changing a filter resets to page 1 and clears any selection — otherwise "all matching"
  would quietly come to mean a different set of rows than the reviewer agreed to.
- Filters, sort and page live in the URL: back button works, a filtered queue is
  shareable, a refresh does not lose the reviewer's place.

**Input**
- Search containing FULLTEXT operators (`+ - * " ( ) ~ @`) is sanitised — otherwise a
  search for `+++` throws a SQL syntax error at the user.
- Searches shorter than MySQL's `innodb_ft_min_token_size` (3) fall back to `LIKE`, since
  FULLTEXT cannot match them at all.
- Searches containing `@` route to the indexed email column instead.
- `javascript:` and `data:` URLs rejected — these would otherwise end up in an anchor on a
  public marketing page.
- Body length, all field lengths, rating range, and required-link-for-non-written enforced
  in Zod *and* as database `CHECK` constraints.
- Unknown JSON keys rejected (`.strict()`), malformed JSON returns 400 not a 500.
- `utf8mb4` throughout — emoji, CJK and RTL text round-trip intact. The seed data includes
  deliberately hostile rows (XSS strings, SQL fragments, a 4,900-character body, emoji-only
  fields) so this is testable without typing anything.
- Public form is rate-limited per IP with a honeypot field.

**Authorization** — the brief says the API will be called directly with the viewer's
session, so this is enforced server-side, not in the UI:
- Every mutating route calls `requireReviewer()` and returns 403.
- A viewer's status filter is **overwritten** to `approved`, not defaulted:
  `?status=pending` as a viewer returns approved rows.
- `customer_email` is stripped from viewer payloads in the serializer, so it never reaches
  the wire.
- The session cookie is HMAC-signed; editing the role in devtools fails.
- `./scripts/verify-authz.sh` asserts all of the above against a running server.

## Edge cases deliberately skipped

- **Real authentication**, multi-tenancy, password reset — explicitly out of scope.
- **Real email/Slack delivery** — notifications are persisted and logged, as specified.
- **File and video uploads** — link field only, as specified.
- **Bulk undo.** The data supports it (`from_status` per row, keyed by `bulk_action_id`);
  I ran out of day. This is the first thing I would build next.
- **Retry/backoff on notifications.** Deliberate, not an oversight: "sending" is a log
  write and cannot fail, so retry logic would be dead code. The `attempts` / `last_error`
  columns exist as the seam where a real provider adapter slots in.
- **Per-reviewer queue claiming.** With many reviewers you would want rows leased so two
  people do not work the same submission. The concurrency guards make that safe, but not
  efficient.
- **Soft delete / GDPR erasure**, i18n, and an approval-expiry workflow.

---

## What breaks first at 10x

Measured on this machine (MySQL 8.0.46, WSL2 → Windows MySQL), at both sizes.

| Operation | @ 20,015 rows | @ 200,015 rows | change |
|---|---|---|---|
| Queue page 1 (status tab, newest first) | 0.11 ms | **0.07 ms** | flat |
| Sort by rating (heavy ties) | 0.07 ms | **0.07 ms** | flat |
| FULLTEXT search | 0.03 ms | **18 ms** | grows |
| Filtered `COUNT(*)` | 3.8 ms | **90 ms** | ~24x |
| Deep page (`OFFSET` to the end) | 6.3 ms | **121 ms** | ~19x |
| Bulk approve everything pending | 12,074 rows in 2.4 s | **120,162 rows in 20.5 s** | linear (5,851 rows/s) |

The bulk job stayed linear and the indexed reads stayed flat — the covering indexes are
doing their job. Two things degrade, and one of them is the real answer.

**1. The filtered `COUNT(*)` goes first — 3.8 ms to 90 ms.** It scales linearly with
matching rows because MySQL walks the index to count them, and it runs on every filter
change.
*Fix:* the count is already a separate endpoint from the list, cached client-side per
filter, so paging does not re-pay it. Beyond that I would stop showing an exact total —
`hasMore` plus "20,000+" is enough for a reviewer — and keep exact counts only for the
status tabs, maintained as counters.

**2. Deep `OFFSET` pagination — 6.3 ms to 121 ms.** `LIMIT 50 OFFSET 120000` walks 120,000
index entries to throw them away. Still usable at 200k precisely because the scan stays
inside a covering index, but it is linear and page one is unaffected, so the cost is
invisible until someone jumps to the end. *Fix:* keyset pagination for next/previous (which the bulk worker already uses),
keeping page numbers only as a "jump to date" affordance.

**3. Single-worker job throughput — 5,851 rows/second.** 120,162 rows took 20.5 s on one
worker. That is fine for one reviewer and uncomfortable for ten, since jobs queue behind
each other. *Fix:*
`FOR UPDATE SKIP LOCKED` is already in the claim query, so multiple workers can run today;
past that I would partition by id range, and at that point BullMQ starts to earn its
keep for fair scheduling between reviewers.

**With 10x more reviewers** (rather than 10x data), different things break first:
- **Connection pool exhaustion.** The pool is 10 per process. Twenty concurrent reviewers
  paging quickly would queue. Fix: size the pool properly, add a read replica for the
  viewer gallery.
- **Lock contention between overlapping bulk jobs.** Two reviewers bulk-approving
  intersecting filters will contend on the same rows. Correctness holds (that is what the
  guards are for) but throughput drops. Fix: coalesce overlapping jobs, or serialise per
  filter signature.
- **The in-memory rate limiter stops working**, because it is per-process. Fix: move it to
  Redis or the edge — this is the first place Redis genuinely earns its place.

---

## What I would build next

1. **Undo for bulk actions.** The audit log already stores `from_status` per row keyed by
   `bulk_action_id`, so undo is a reverse job over those events. Highest value for the
   effort, and it makes a destructive action feel safe.
2. **Saved views.** Reviewers work the same filters daily; the URL already encodes them.
3. **A real notification adapter** behind the outbox, with retries that would then be
   meaningful.
4. **Per-reviewer claiming**, so two people working the queue never collide.
5. **Better search.** MySQL FULLTEXT went from 0.03 ms to 18 ms across the 10x, and its
   relevance ranking is mediocre regardless. At a certain size this wants a real search
   index.

---

## Project layout

```
migrations/001_init.sql      schema, with the index reasoning inline
scripts/seed.ts              20k fake submissions + deliberately hostile rows
scripts/verify-authz.sh      asserts the viewer cannot mutate anything
src/app/                     routes: /queue (main), /submit, /approved, /api/*
src/server/
  repos/filterSql.ts         THE filter builder — list, count and bulk all use it
  repos/submissions.ts       queries + role-aware serialisation
  services/review.ts         single decisions (transactional)
  services/bulk.ts           job enqueue, idempotency, claiming
  auth/                      signed session, guards
  validation/                Zod schemas shared with the client
src/worker/                  chunked bulk processing + notification dispatch
tests/                       21 tests against a real MySQL schema
```

## Tests

21 tests, run with `npm test`. They talk to a real MySQL schema rather than mocks, because
the risk in this app lives in SQL — transactions, index behaviour, concurrent updates —
and mocking the database would only test the mock.

They cover what I would be embarrassed to get wrong: the bulk job affects exactly the
matching rows and nothing else; the invariant `processed == events == notifications` holds;
a concurrent decision is not clobbered; the snapshot boundary excludes late arrivals;
idempotent retries run once; a viewer cannot read pending rows, see emails, or forge a
session; and no user-supplied string can reach `ORDER BY`.
