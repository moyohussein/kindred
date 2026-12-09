-- Migration 0005: Kindred project directory and GitHub Projects V2 links.
-- A Kindred project is a public discovery listing. A linked GitHub Projects V2
-- board is optional and remains the source of truth for board items and fields.

CREATE TABLE kindred_projects (
  id                       TEXT PRIMARY KEY,
  slug                     TEXT NOT NULL UNIQUE,
  owner_user_id            TEXT NOT NULL,
  owner_login              TEXT NOT NULL,
  name                     TEXT NOT NULL,
  tagline                  TEXT NOT NULL,
  description              TEXT NOT NULL,
  category                 TEXT NOT NULL,
  website_url              TEXT,
  repo_full_name           TEXT NOT NULL UNIQUE,
  repo_node_id             TEXT NOT NULL,
  repo_url                 TEXT NOT NULL,
  repo_default_branch      TEXT NOT NULL,
  primary_language         TEXT,
  license_spdx             TEXT,
  stars                    INTEGER NOT NULL DEFAULT 0,
  forks                    INTEGER NOT NULL DEFAULT 0,
  open_issues              INTEGER NOT NULL DEFAULT 0,
  topics_json              TEXT NOT NULL DEFAULT '[]',
  skills_json              TEXT NOT NULL DEFAULT '[]',
  contribution_types_json  TEXT NOT NULL DEFAULT '[]',
  status                   TEXT NOT NULL DEFAULT 'published'
                           CHECK (status IN ('draft', 'published', 'archived')),
  verified_permission     TEXT NOT NULL CHECK (verified_permission IN ('ADMIN', 'MAINTAIN', 'WRITE')),
  github_project_id        TEXT,
  github_project_title     TEXT,
  github_project_url       TEXT,
  github_project_number    INTEGER,
  created_at               INTEGER NOT NULL,
  updated_at               INTEGER NOT NULL,
  published_at             INTEGER
);

CREATE INDEX idx_kindred_projects_status_created
  ON kindred_projects (status, published_at DESC);
CREATE INDEX idx_kindred_projects_owner
  ON kindred_projects (owner_user_id, updated_at DESC);
CREATE INDEX idx_kindred_projects_category
  ON kindred_projects (category, status);

CREATE TABLE kindred_project_maintainers (
  project_id TEXT NOT NULL REFERENCES kindred_projects(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL,
  login      TEXT NOT NULL,
  role       TEXT NOT NULL CHECK (role IN ('owner', 'maintainer')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, user_id)
);

CREATE INDEX idx_kindred_project_maintainers_user
  ON kindred_project_maintainers (user_id, created_at DESC);

CREATE UNIQUE INDEX idx_kindred_projects_repo_full_name_nocase
  ON kindred_projects (lower(repo_full_name));
