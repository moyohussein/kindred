import type {
  JoiningPolicy,
  ProjectInvitation,
  ProjectMembership,
  ProjectMembershipContext,
} from '../../shared/types'

/**
 * The join/follow CTA state machine for the project page. Pure, so tests can
 * cover every state without rendering React.
 */

export interface MembershipViewInput {
  signedIn: boolean
  isMaintainer: boolean
  context: Pick<ProjectMembershipContext, 'policy' | 'membership' | 'follow' | 'invitation'> | undefined
}

export type JoinState =
  | { kind: 'anonymous' }
  | { kind: 'manage' }
  | { kind: 'joined' }
  | { kind: 'pending' }
  | { kind: 'invitation' }
  | { kind: 'join' }
  | { kind: 'request'; policy: Extract<JoiningPolicy, 'approval' | 'invitation'> }

export interface MembershipView {
  joinState: JoinState
  following: boolean
  showLeave: boolean
  showWithdraw: boolean
}

export function deriveMembershipView(input: MembershipViewInput): MembershipView {
  const { signedIn, isMaintainer, context } = input
  if (!signedIn) return { joinState: { kind: 'anonymous' }, following: false, showLeave: false, showWithdraw: false }

  const membership = context?.membership ?? null
  const invitation = context?.invitation ?? null
  const following = context?.follow !== null && context?.follow !== undefined

  if (isMaintainer && membership?.status !== 'active') {
    return { joinState: { kind: 'manage' }, following, showLeave: false, showWithdraw: false }
  }

  if (membership?.status === 'active') {
    return { joinState: { kind: 'joined' }, following, showLeave: true, showWithdraw: false }
  }
  if (membership?.status === 'pending') {
    return { joinState: { kind: 'pending' }, following, showLeave: false, showWithdraw: true }
  }
  if (invitation && invitation.expiresAt > Date.now()) {
    return { joinState: { kind: 'invitation' }, following, showLeave: false, showWithdraw: false }
  }
  if (context?.policy === 'open') {
    return { joinState: { kind: 'join' }, following, showLeave: false, showWithdraw: false }
  }
  if (context?.policy === 'approval' || context?.policy === 'invitation') {
    return {
      joinState: { kind: 'request', policy: context.policy },
      following,
      showLeave: false,
      showWithdraw: false,
    }
  }
  // Context not loaded yet: default to the join CTA and let the API arbitrate.
  return { joinState: { kind: 'join' }, following, showLeave: false, showWithdraw: false }
}

export function invitationStatusLabel(invitation: Pick<ProjectInvitation, 'status' | 'expiresAt'>, now = Date.now()): string {
  if (invitation.status === 'pending' && invitation.expiresAt <= now) return 'Expired'
  switch (invitation.status) {
    case 'pending': return 'Pending'
    case 'accepted': return 'Accepted'
    case 'declined': return 'Declined'
    case 'revoked': return 'Revoked'
    case 'expired': return 'Expired'
  }
}

export function membershipStatusLabel(membership: Pick<ProjectMembership, 'status'>): string {
  switch (membership.status) {
    case 'active': return 'Member'
    case 'pending': return 'Request pending'
    case 'declined': return 'Request declined'
    case 'left': return 'Left the project'
    case 'removed': return 'Removed'
  }
}

export const INTEREST_AREA_LABELS: Record<string, string> = {
  'frontend': 'Frontend development',
  'backend': 'Backend development',
  'full-stack': 'Full-stack development',
  'mobile': 'Mobile development',
  'devops': 'DevOps and infrastructure',
  'ai-ml': 'AI and machine learning',
  'documentation': 'Documentation',
  'testing': 'Testing and quality assurance',
  'design': 'Design and UI/UX',
  'community': 'Community and support',
}

export const EXPERIENCE_LEVEL_LABELS: Record<string, string> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
  expert: 'Expert',
}
