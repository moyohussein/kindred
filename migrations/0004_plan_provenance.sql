-- Migration 0004: plan provenance + editable checklists
-- Additive only (spec 8.2).

-- Where a checklist step came from: seeded from a plan, or added by the user.
ALTER TABLE contribution_steps ADD COLUMN source TEXT NOT NULL DEFAULT 'plan';
-- Set when the user renames a step, so regeneration can warn before discarding.
ALTER TABLE contribution_steps ADD COLUMN edited INTEGER NOT NULL DEFAULT 0;

-- The plan itself, so the workspace can show its summary, source and date.
ALTER TABLE contributions ADD COLUMN plan_summary TEXT;
ALTER TABLE contributions ADD COLUMN plan_generated_at INTEGER;
-- 'ai', 'template' or 'saved' (imported from the saved-issue plan).
ALTER TABLE contributions ADD COLUMN plan_source TEXT;
