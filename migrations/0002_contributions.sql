-- Migration 0002: contribution tracking + skipped-issue archive
-- Additive only: existing swipes and matches are preserved (spec 8.2).

-- The skipped archive needs the issue snapshot to render without calling GitHub.
-- Rows created before this migration have NULL here and are simply not listed.
ALTER TABLE swipes ADD COLUMN issue_json TEXT;

CREATE TABLE contributions (
  user_id          TEXT    NOT NULL,
  issue_id         TEXT    NOT NULL,
  issue_json       TEXT    NOT NULL,
  status           TEXT    NOT NULL CHECK (
                     status IN ('saved', 'exploring', 'in_progress', 'pr_submitted', 'merged', 'not_pursuing')
                   ),
  notes            TEXT,
  pull_request_url TEXT,
  started_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  completed_at     INTEGER,
  PRIMARY KEY (user_id, issue_id)
);

CREATE INDEX idx_contributions_user_status
  ON contributions (user_id, status, updated_at DESC);

-- Status history. The UI does not surface this yet, but the record is written
-- from the start so history is not lost once it does.
CREATE TABLE contribution_events (
  id         TEXT    PRIMARY KEY,
  user_id    TEXT    NOT NULL,
  issue_id   TEXT    NOT NULL,
  event_type TEXT    NOT NULL,
  from_value TEXT,
  to_value   TEXT,
  actor      TEXT    NOT NULL CHECK (actor IN ('user', 'github_sync')),
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_contribution_events_user
  ON contribution_events (user_id, issue_id, created_at DESC);
