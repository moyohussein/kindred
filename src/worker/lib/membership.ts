import { INTEREST_AREA_KEYS } from '../../shared/types'
import type {
  CommunityLink,
  ExperienceLevel,
  InterestArea,
  JoiningPolicy,
  MembershipStatus,
  OnboardingItem,
} from '../../shared/types'

/**
 * Shared membership rules for the worker. Route handlers stay thin; the state
 * machine, the token scheme and the serializers live here so tests can cover
 * the rules without a database.
 */

export const JOINING_POLICIES = ['open', 'approval', 'invitation'] as const

export const EXPERIENCE_LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'] as const

export const INTEREST_AREAS = INTEREST_AREA_KEYS

export const COMMUNITY_LINK_TYPES = ['discord', 'slack', 'discussions', 'docs', 'forum', 'other'] as const

export const DEFAULT_ONBOARDING: OnboardingItem[] = [
  { id: 'read-docs', label: 'Read the project documentation' },
  { id: 'contrib-guidelines', label: 'Review contribution guidelines' },
  { id: 'dev-env', label: 'Set up the development environment' },
  { id: 'codebase', label: 'Understand the codebase' },
  { id: 'find-issue', label: 'Find an issue to work on' },
  { id: 'first-pr', label: 'Submit your first pull request' },
]

export const INVITATION_TTL_MS = 14 * 24 * 60 * 60 * 1000
export const INVITATION_MIN_TTL_MS = 24 * 60 * 60 * 1000
export const INVITATION_MAX_TTL_MS = 90 * 24 * 60 * 60 * 1000

/**
 * Which transitions the membership state machine allows. Rejoining after
 * `left` or `removed` reuses the same row (unique on project+user), so those
 * transitions are legal; the row's history lives in the events table.
 */
const ALLOWED_TRANSITIONS: Record<MembershipStatus, MembershipStatus[]> = {
  pending: ['active', 'declined'],
  active: ['left', 'removed'],
  declined: ['pending', 'active'],
  left: ['pending', 'active'],
  removed: ['pending', 'active'],
}

export function canTransition(from: MembershipStatus, to: MembershipStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false
}

export function isMaintainerRole(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'maintainer'
}

/** Both owners and maintainers may review requests and manage members. */
export function canManageMembers(role: string | null | undefined): boolean {
  return isMaintainerRole(role)
}

export interface MembershipRow {
  id: string
  project_id: string
  user_id: string
  user_login: string
  status: MembershipStatus
  interest_areas_json: string
  experience_level: string | null
  introduction: string | null
  is_public: number
  onboarding_json: string
  requested_at: number | null
  joined_at: number | null
  reviewed_by: string | null
  reviewed_at: number | null
  created_at: number
  updated_at: number
}

export function parseArray(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

export function toMembership(row: MembershipRow): {
  id: string
  userId: string
  projectId: string
  status: MembershipStatus
  interestAreas: InterestArea[]
  experienceLevel: ExperienceLevel | null
  introduction: string | null
  isPublic: boolean
  requestedAt: number | null
  joinedAt: number | null
  createdAt: number
} {
  return {
    id: row.id,
    userId: row.user_id,
    projectId: row.project_id,
    status: row.status,
    interestAreas: parseArray(row.interest_areas_json) as InterestArea[],
    experienceLevel: (row.experience_level as ExperienceLevel | null) ?? null,
    introduction: row.introduction,
    isPublic: row.is_public === 1,
    requestedAt: row.requested_at,
    joinedAt: row.joined_at,
    createdAt: row.created_at,
  }
}

/** Public listing rows expose the login, never emails, tokens or introductions. */
export function toPublicMember(row: MembershipRow): { login: string; joinedAt: number; interestAreas: InterestArea[] } {
  return {
    login: row.user_login,
    joinedAt: row.joined_at ?? row.created_at,
    interestAreas: parseArray(row.interest_areas_json) as InterestArea[],
  }
}

export function parseOnboarding(raw: string | null | undefined): OnboardingItem[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value.filter((item): item is OnboardingItem =>
      typeof item === 'object' && item !== null &&
      typeof (item as OnboardingItem).id === 'string' && typeof (item as OnboardingItem).label === 'string',
    )
  } catch {
    return []
  }
}

export function parseCommunityLinks(raw: string | null | undefined): CommunityLink[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value.filter((item): item is CommunityLink =>
      typeof item === 'object' && item !== null &&
      typeof (item as CommunityLink).type === 'string' &&
      typeof (item as CommunityLink).label === 'string' &&
      typeof (item as CommunityLink).url === 'string',
    )
  } catch {
    return []
  }
}

/** An unpredictable, single-use invitation token. Only the hash is stored. */
export function generateInvitationToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function hashInvitationToken(token: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(token))
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('')
}
