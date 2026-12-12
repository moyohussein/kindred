import { describe, it, expect } from 'vitest'
import {
  canManageMembers,
  canTransition,
  generateInvitationToken,
  hashInvitationToken,
  parseArray,
  parseCommunityLinks,
  parseOnboarding,
  toMembership,
  toPublicMember,
  type MembershipRow,
} from '../src/worker/lib/membership'
import {
  deriveMembershipView,
  invitationStatusLabel,
  membershipStatusLabel,
} from '../src/web/lib/membershipState'
import type { ProjectMembershipContext } from '../src/shared/types'

function row(overrides: Partial<MembershipRow> = {}): MembershipRow {
  return {
    id: 'm1',
    project_id: 'p1',
    user_id: 'u1',
    user_login: 'octocat',
    status: 'active',
    interest_areas_json: JSON.stringify(['frontend', 'testing']),
    experience_level: 'intermediate',
    introduction: 'I love this project',
    is_public: 1,
    onboarding_json: '[]',
    requested_at: 100,
    joined_at: 200,
    reviewed_by: 'owner1',
    reviewed_at: 150,
    created_at: 90,
    updated_at: 200,
    ...overrides,
  }
}

describe('canTransition', () => {
  it('allows the happy path: pending to active', () => {
    expect(canTransition('pending', 'active')).toBe(true)
  })

  it('allows leaving and removal from active', () => {
    expect(canTransition('active', 'left')).toBe(true)
    expect(canTransition('active', 'removed')).toBe(true)
  })

  it('allows rejoining after leaving or being removed', () => {
    expect(canTransition('left', 'active')).toBe(true)
    expect(canTransition('left', 'pending')).toBe(true)
    expect(canTransition('removed', 'active')).toBe(true)
    expect(canTransition('removed', 'pending')).toBe(true)
  })

  it('allows withdrawing a request only through declined', () => {
    expect(canTransition('pending', 'declined')).toBe(true)
  })

  it('rejects invalid transitions', () => {
    expect(canTransition('declined', 'left')).toBe(false)
    expect(canTransition('declined', 'removed')).toBe(false)
    expect(canTransition('active', 'pending')).toBe(false)
    expect(canTransition('active', 'declined')).toBe(false)
    expect(canTransition('pending', 'left')).toBe(false)
    expect(canTransition('pending', 'removed')).toBe(false)
  })
})

describe('canManageMembers', () => {
  it('accepts owners and maintainers only', () => {
    expect(canManageMembers('owner')).toBe(true)
    expect(canManageMembers('maintainer')).toBe(true)
    expect(canManageMembers(null)).toBe(false)
    expect(canManageMembers(undefined)).toBe(false)
    expect(canManageMembers('contributor')).toBe(false)
  })
})

describe('invitation tokens', () => {
  it('generates 64 hex characters and unique tokens', () => {
    const token = generateInvitationToken()
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(token).not.toBe(generateInvitationToken())
  })

  it('hashes deterministically and only via the secret', async () => {
    const token = generateInvitationToken()
    const a = await hashInvitationToken(token, 'secret-1')
    const b = await hashInvitationToken(token, 'secret-1')
    const c = await hashInvitationToken(token, 'secret-2')
    expect(a).toBe(b)
    expect(a).not.toBe(c)
    expect(a).not.toContain(token)
  })
})

describe('serializers', () => {
  it('parseArray returns strings only and survives garbage', () => {
    expect(parseArray('["a","b"]')).toEqual(['a', 'b'])
    expect(parseArray('[1,2]')).toEqual([])
    expect(parseArray('not json')).toEqual([])
    expect(parseArray(null)).toEqual([])
  })

  it('parseOnboarding keeps well-formed items and drops the rest', () => {
    const raw = JSON.stringify([{ id: 'a', label: 'Read docs' }, { id: 3 }, 'junk', { id: 'b' }])
    expect(parseOnboarding(raw)).toEqual([{ id: 'a', label: 'Read docs' }])
    expect(parseOnboarding('nope')).toEqual([])
    expect(parseOnboarding(null)).toEqual([])
  })

  it('parseCommunityLinks keeps well-formed links and drops the rest', () => {
    const raw = JSON.stringify([
      { type: 'discord', label: 'Chat', url: 'https://discord.gg/x' },
      { type: 'discord' },
      42,
    ])
    expect(parseCommunityLinks(raw)).toEqual([{ type: 'discord', label: 'Chat', url: 'https://discord.gg/x' }])
    expect(parseCommunityLinks('[[]]')).toEqual([])
  })

  it('toMembership exposes the full member view', () => {
    const member = toMembership(row())
    expect(member.userId).toBe('u1')
    expect(member.status).toBe('active')
    expect(member.interestAreas).toEqual(['frontend', 'testing'])
    expect(member.isPublic).toBe(true)
  })

  it('toPublicMember never leaks introductions, ids or review data', () => {
    const member = toPublicMember(row({ is_public: 1 }))
    expect(member).toEqual({
      login: 'octocat',
      joinedAt: 200,
      interestAreas: ['frontend', 'testing'],
    })
    expect(Object.keys(member)).not.toContain('introduction')
    expect(Object.keys(member)).not.toContain('userId')
  })

  it('toPublicMember falls back to created_at when never joined', () => {
    expect(toPublicMember(row({ joined_at: null })).joinedAt).toBe(90)
  })
})

describe('deriveMembershipView', () => {
  const base: ProjectMembershipContext = {
    policy: 'open',
    membership: null,
    follow: null,
    invitation: null,
  }

  it('shows the sign-in CTA for anonymous visitors without a membership', () => {
    const view = deriveMembershipView({ signedIn: false, isMaintainer: false, context: base })
    expect(view.joinState).toEqual({ kind: 'anonymous' })
    expect(view.following).toBe(false)
  })

  it('routes maintainers without an active membership to manage', () => {
    const view = deriveMembershipView({ signedIn: true, isMaintainer: true, context: base })
    expect(view.joinState).toEqual({ kind: 'manage' })
  })

  it('still shows the member state to maintainers who also joined', () => {
    const context = { ...base, membership: { id: 'm', userId: 'u1', projectId: 'p1', status: 'active' as const, interestAreas: [], experienceLevel: null, introduction: null, isPublic: false, requestedAt: null, joinedAt: 1, createdAt: 1 } }
    const view = deriveMembershipView({ signedIn: true, isMaintainer: true, context })
    expect(view.joinState).toEqual({ kind: 'joined' })
    expect(view.showLeave).toBe(true)
  })

  it('offers direct join only on open projects', () => {
    expect(deriveMembershipView({ signedIn: true, isMaintainer: false, context: base }).joinState)
      .toEqual({ kind: 'join' })
    expect(deriveMembershipView({
      signedIn: true, isMaintainer: false,
      context: { ...base, policy: 'approval' },
    }).joinState).toEqual({ kind: 'request', policy: 'approval' })
    expect(deriveMembershipView({
      signedIn: true, isMaintainer: false,
      context: { ...base, policy: 'invitation' },
    }).joinState).toEqual({ kind: 'request', policy: 'invitation' })
  })

  it('shows pending with withdraw for applicants', () => {
    const context = { ...base, membership: { id: 'm', userId: 'u1', projectId: 'p1', status: 'pending' as const, interestAreas: [], experienceLevel: null, introduction: null, isPublic: false, requestedAt: 1, joinedAt: null, createdAt: 1 } }
    const view = deriveMembershipView({ signedIn: true, isMaintainer: false, context })
    expect(view.joinState).toEqual({ kind: 'pending' })
    expect(view.showWithdraw).toBe(true)
  })

  it('prefers a live invitation over the default request CTA', () => {
    const context = { ...base, policy: 'invitation' as const, invitation: { id: 'i1', projectName: 'X', expiresAt: Date.now() + 1000 } }
    const view = deriveMembershipView({ signedIn: true, isMaintainer: false, context })
    expect(view.joinState).toEqual({ kind: 'invitation' })
  })

  it('ignores expired invitations', () => {
    const context = { ...base, policy: 'invitation' as const, invitation: { id: 'i1', projectName: 'X', expiresAt: Date.now() - 1000 } }
    const view = deriveMembershipView({ signedIn: true, isMaintainer: false, context })
    expect(view.joinState).toEqual({ kind: 'request', policy: 'invitation' })
  })

  it('tracks the follow state independently of membership', () => {
    const context = { ...base, follow: { projectId: 'p1', notificationsEnabled: true, createdAt: 1 } }
    const view = deriveMembershipView({ signedIn: true, isMaintainer: false, context })
    expect(view.joinState).toEqual({ kind: 'join' })
    expect(view.following).toBe(true)
  })

  it('defaults to the join CTA while the context is loading', () => {
    const view = deriveMembershipView({ signedIn: true, isMaintainer: false, context: undefined })
    expect(view.joinState).toEqual({ kind: 'join' })
  })
})

describe('status labels', () => {
  it('labels expired pending invitations as expired', () => {
    expect(invitationStatusLabel({ status: 'pending', expiresAt: 1000 }, 2000)).toBe('Expired')
    expect(invitationStatusLabel({ status: 'pending', expiresAt: 3000 }, 2000)).toBe('Pending')
    expect(invitationStatusLabel({ status: 'accepted', expiresAt: 1000 }, 2000)).toBe('Accepted')
  })

  it('labels every membership status', () => {
    expect(membershipStatusLabel({ status: 'active' })).toBe('Member')
    expect(membershipStatusLabel({ status: 'pending' })).toBe('Request pending')
    expect(membershipStatusLabel({ status: 'declined' })).toBe('Request declined')
    expect(membershipStatusLabel({ status: 'left' })).toBe('Left the project')
    expect(membershipStatusLabel({ status: 'removed' })).toBe('Removed')
  })
})
