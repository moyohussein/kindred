-- Migration 0001: initial schema for Kindred
-- user_id is the GitHub numeric user id (stored as TEXT)

CREATE TABLE swipes (
  user_id    TEXT    NOT NULL,
  issue_id   TEXT    NOT NULL,
  direction  TEXT    NOT NULL CHECK (direction IN ('right', 'left')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, issue_id)
);

CREATE TABLE matches (
  user_id    TEXT    NOT NULL,
  issue_id   TEXT    NOT NULL,
  issue_json TEXT    NOT NULL,
  blurb      TEXT,
  steps_json TEXT,
  saved_at   INTEGER NOT NULL,
  PRIMARY KEY (user_id, issue_id)
);

CREATE INDEX idx_swipes_user_time ON swipes (user_id, created_at DESC);
