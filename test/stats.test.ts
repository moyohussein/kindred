import { describe, expect, it } from 'vitest'
import { PROFILE_STATS_SQL, toProfileStats } from '../src/worker/lib/stats'

const row = {
  saved: 4,
  tracked: 3,
  in_progress: 1,
  merged: 2,
  skipped: 7,
}

describe('toProfileStats', () => {
  it('maps snake_case columns onto the client shape', () => {
    expect(toProfileStats(row)).toEqual({
      saved: 4,
      tracked: 3,
      inProgress: 1,
      merged: 2,
      skipped: 7,
    })
  })

  it('returns undefined when the read failed', () => {
    expect(toProfileStats(null)).toBeUndefined()
  })

  it('keeps zeroes rather than treating them as missing', () => {
    expect(toProfileStats({ saved: 0, tracked: 0, in_progress: 0, merged: 0, skipped: 0 }))
      .toEqual({ saved: 0, tracked: 0, inProgress: 0, merged: 0, skipped: 0 })
  })
})

describe('PROFILE_STATS_SQL', () => {
  it('counts each stat from its own table', () => {
    expect(PROFILE_STATS_SQL).toContain('FROM matches')
    expect(PROFILE_STATS_SQL).toContain("FROM contributions WHERE user_id = ?1 AND status = 'in_progress'")
    expect(PROFILE_STATS_SQL).toContain("FROM contributions WHERE user_id = ?1 AND status = 'merged'")
    expect(PROFILE_STATS_SQL).toContain("FROM swipes WHERE user_id = ?1 AND direction = 'left'")
  })

  it('binds the user id once, positionally', () => {
    expect(PROFILE_STATS_SQL).toContain('?1')
    expect(PROFILE_STATS_SQL).not.toContain('?2')
  })
})
