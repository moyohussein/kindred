import type { ProfileStats } from '../../shared/types'

interface StatsRow {
  saved: number
  tracked: number
  in_progress: number
  merged: number
  skipped: number
}

export const PROFILE_STATS_SQL = `SELECT
  (SELECT COUNT(*) FROM matches WHERE user_id = ?1) AS saved,
  (SELECT COUNT(*) FROM contributions WHERE user_id = ?1) AS tracked,
  (SELECT COUNT(*) FROM contributions WHERE user_id = ?1 AND status = 'in_progress') AS in_progress,
  (SELECT COUNT(*) FROM contributions WHERE user_id = ?1 AND status = 'merged') AS merged,
  (SELECT COUNT(*) FROM swipes WHERE user_id = ?1 AND direction = 'left') AS skipped`

/** Maps the single stats row onto the client shape. */
export function toProfileStats(row: StatsRow | null): ProfileStats | undefined {
  if (row === null) return undefined
  return {
    saved: row.saved,
    tracked: row.tracked,
    inProgress: row.in_progress,
    merged: row.merged,
    skipped: row.skipped,
  }
}

/**
 * Counts everything the profile page shows. A failed read resolves to
 * `undefined` rather than failing the request: the profile still has the
 * GitHub account details to render.
 */
export async function loadProfileStats(db: D1Database, userId: string): Promise<ProfileStats | undefined> {
  const row = await db
    .prepare(PROFILE_STATS_SQL)
    .bind(userId)
    .first<StatsRow>()
    .catch(() => null)
  return toProfileStats(row)
}
