-- Migration 0003: contribution checklist steps
-- Additive only (spec 8.2): no existing table is modified.

CREATE TABLE contribution_steps (
  id         TEXT    PRIMARY KEY,
  user_id    TEXT    NOT NULL,
  issue_id   TEXT    NOT NULL,
  title      TEXT    NOT NULL,
  completed  INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
  position   INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_contribution_steps_user_issue
  ON contribution_steps (user_id, issue_id, position);
