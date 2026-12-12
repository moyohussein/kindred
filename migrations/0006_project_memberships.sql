-- Migration 0006: project membership, follows, invitations and audit events.
-- Kindred membership is separate from GitHub repository collaboration: nothing
-- here grants write access to GitHub repositories or Projects V2 boards.

ALTER TABLE kindred_projects ADD COLUMN joining_policy TEXT NOT NULL DEFAULT 'open'
  CHECK (joining_policy IN ('open', 'approval', 'invitation'));
ALTER TABLE kindred_projects ADD COLUMN contribution_guidelines TEXT;
ALTER TABLE kindred_projects ADD COLUMN community_links_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE kindred_projects ADD COLUMN onboarding_json TEXT NOT NULL DEFAULT '[]';

CREATE TABLE project_memberships (
  id                  TEXT PRIMARY KEY,
  project_id          TEXT NOT NULL REFERENCES kindred_projects(id) ON DELETE CASCADE,
  user_id             TEXT NOT NULL,
  user_login          TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'active', 'declined', 'left', 'removed')),
  interest_areas_json TEXT NOT NULL DEFAULT '[]',
  experience_level    TEXT CHECK (experience_level IN ('beginner', 'intermediate', 'advanced', 'expert')),
  introduction        TEXT,
  is_public           INTEGER NOT NULL DEFAULT 0,
  onboarding_json     TEXT NOT NULL DEFAULT '[]',
  requested_at        INTEGER,
  joined_at           INTEGER,
  reviewed_by         TEXT,
  reviewed_at         INTEGER,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  UNIQUE (project_id, user_id)
);

-- A user's joined projects; member lists and pending review queues.
CREATE INDEX idx_project_memberships_user
  ON project_memberships (user_id, status, joined_at DESC);
CREATE INDEX idx_project_memberships_project
  ON project_memberships (project_id, status, requested_at DESC);

CREATE TABLE project_follows (
  id                    TEXT PRIMARY KEY,
  project_id            TEXT NOT NULL REFERENCES kindred_projects(id) ON DELETE CASCADE,
  user_id               TEXT NOT NULL,
  notifications_enabled INTEGER NOT NULL DEFAULT 1,
  created_at            INTEGER NOT NULL,
  UNIQUE (project_id, user_id)
);

CREATE INDEX idx_project_follows_user ON project_follows (user_id, created_at DESC);

CREATE TABLE project_invitations (
  id              TEXT PRIMARY KEY,
  project_id      TEXT NOT NULL REFERENCES kindred_projects(id) ON DELETE CASCADE,
  invited_user_id TEXT NOT NULL,
  invited_login   TEXT NOT NULL,
  invited_by      TEXT NOT NULL,
  token_hash      TEXT NOT NULL UNIQUE,
  status          TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  expires_at      INTEGER NOT NULL,
  accepted_at     INTEGER,
  declined_at     INTEGER,
  revoked_at      INTEGER,
  created_at      INTEGER NOT NULL
);

CREATE INDEX idx_project_invitations_project
  ON project_invitations (project_id, status, created_at DESC);
CREATE INDEX idx_project_invitations_user
  ON project_invitations (invited_user_id, status);

-- Append-only audit history. Never updated or deleted by application code.
CREATE TABLE project_membership_events (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL REFERENCES kindred_projects(id) ON DELETE CASCADE,
  user_id       TEXT,
  actor_id      TEXT,
  event_type    TEXT NOT NULL CHECK (event_type IN (
                   'request_submitted', 'request_withdrawn', 'request_approved',
                   'request_declined', 'member_joined', 'member_left', 'member_removed',
                   'invitation_sent', 'invitation_accepted', 'invitation_declined',
                   'invitation_revoked')),
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at    INTEGER NOT NULL
);

CREATE INDEX idx_project_membership_events_project
  ON project_membership_events (project_id, created_at DESC);
CREATE INDEX idx_project_membership_events_user
  ON project_membership_events (project_id, user_id, created_at DESC);
