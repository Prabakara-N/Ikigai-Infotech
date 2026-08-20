-- Proof Desk — initial schema
-- Design notes:
--  * Every index below is derived from a query the queue actually runs (see README).
--  * Every ORDER BY in the app ends in `id`. Composite indexes therefore end in `id`
--    so the sort is index-ordered and the tie-break is free. Without the tie-break,
--    rows duplicate/vanish across pages when the sort key ties (rating has 5 distinct
--    values across 20k rows, so ties are the norm, not the exception).

CREATE TABLE submissions (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id       CHAR(26)        NOT NULL,               -- ULID; external identifier
  customer_name   VARCHAR(120)    NOT NULL,
  customer_email  VARCHAR(254)    NOT NULL,
  company         VARCHAR(160)        NULL,
  job_title       VARCHAR(120)        NULL,
  rating          TINYINT UNSIGNED NOT NULL,
  body            TEXT            NOT NULL,
  type            ENUM('written','video','social','review_site') NOT NULL,
  source_url      VARCHAR(2048)       NULL,
  source_site     VARCHAR(60)         NULL,
  status          ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  review_note     VARCHAR(500)        NULL,
  submitted_at    DATETIME(3)     NOT NULL,
  reviewed_at     DATETIME(3)         NULL,
  reviewed_by     VARCHAR(40)         NULL,
  created_at      DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_submissions_public_id (public_id),

  -- default queue view: status tab + newest first
  KEY ix_status_submitted (status, submitted_at, id),
  -- sort by rating within a status tab
  KEY ix_status_rating    (status, rating, id),
  -- type filter within a status tab, still date-ordered
  KEY ix_status_type_sub  (status, type, submitted_at, id),
  -- sort by name within a status tab
  KEY ix_status_name      (status, customer_name, id),
  -- exact lookup: "other submissions by this person", and email search
  KEY ix_email            (customer_email),

  CONSTRAINT ck_rating CHECK (rating BETWEEN 1 AND 5),
  -- a non-written testimonial without a link is not reviewable
  CONSTRAINT ck_source_url CHECK (type = 'written' OR source_url IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Search. FULLTEXT, not LIKE '%q%': a leading wildcard cannot use an index, which is
-- survivable at 20k and fatal at 200k. Added separately so the intent is explicit.
ALTER TABLE submissions
  ADD FULLTEXT KEY ft_submissions_search (customer_name, company, body);


-- Append-only audit log. Written in the SAME transaction as any status change, so the
-- denormalised `submissions.status` and this log cannot drift.
-- `from_status` is what makes bulk undo possible later.
CREATE TABLE submission_events (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  submission_id  BIGINT UNSIGNED NOT NULL,
  actor          VARCHAR(40)     NOT NULL,
  action         ENUM('created','approved','rejected','reverted') NOT NULL,
  from_status    ENUM('pending','approved','rejected') NULL,
  to_status      ENUM('pending','approved','rejected') NOT NULL,
  bulk_action_id BIGINT UNSIGNED NULL,
  note           VARCHAR(500)    NULL,
  created_at     DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_submission (submission_id, id),
  KEY ix_bulk       (bulk_action_id, id),
  CONSTRAINT fk_events_submission FOREIGN KEY (submission_id)
    REFERENCES submissions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;


-- Transactional outbox. The notification row is inserted in the same transaction as the
-- decision, so a crash between "approved" and "notified" cannot lose the notification.
-- No real provider is wired up (per the brief) — the worker writes a structured log line.
CREATE TABLE notifications (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  submission_id   BIGINT UNSIGNED NOT NULL,
  recipient_email VARCHAR(254)    NOT NULL,
  channel         ENUM('email')   NOT NULL DEFAULT 'email',
  template        ENUM('received','approved','rejected') NOT NULL,
  payload         JSON                NULL,
  status          ENUM('pending','sent','failed') NOT NULL DEFAULT 'pending',
  attempts        TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_error      VARCHAR(500)        NULL,
  created_at      DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  sent_at         DATETIME(3)         NULL,
  PRIMARY KEY (id),
  KEY ix_pending (status, id),
  KEY ix_submission (submission_id, id),
  CONSTRAINT fk_notifications_submission FOREIGN KEY (submission_id)
    REFERENCES submissions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;


-- Bulk job record. This is both the queue and the progress read-model — which is exactly
-- why there is no Redis: a second store would duplicate this state and be free to disagree.
CREATE TABLE bulk_actions (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id       CHAR(26)        NOT NULL,
  actor           VARCHAR(40)     NOT NULL,
  action          ENUM('approve','reject') NOT NULL,
  filter_json     JSON            NOT NULL,   -- snapshot of what the reviewer was looking at
  excluded_ids    JSON                NULL,   -- "select all except these", capped in validation
  max_id          BIGINT UNSIGNED NOT NULL,   -- snapshot boundary: ignore rows created after enqueue
  cursor_id       BIGINT UNSIGNED NOT NULL DEFAULT 0,  -- resume point; survives worker crash
  total_count     INT UNSIGNED    NOT NULL DEFAULT 0,
  processed_count INT UNSIGNED    NOT NULL DEFAULT 0,
  skipped_count   INT UNSIGNED    NOT NULL DEFAULT 0,   -- already decided by someone else
  status          ENUM('queued','running','completed','failed','cancelled') NOT NULL DEFAULT 'queued',
  idempotency_key VARCHAR(64)     NOT NULL,   -- a retry on a flaky link must not run twice
  error           VARCHAR(1000)       NULL,
  lease_expires_at DATETIME(3)        NULL,   -- a dead worker's job is reclaimable
  started_at      DATETIME(3)         NULL,
  finished_at     DATETIME(3)         NULL,
  created_at      DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_public_id (public_id),
  UNIQUE KEY uq_idempotency (idempotency_key),
  KEY ix_claim (status, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
