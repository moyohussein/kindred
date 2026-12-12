// Shared types used by both Worker and web code
// Do not import Worker-only or browser-only APIs here

export interface GitHubUser {
  id: string;
  login: string;
  avatarUrl: string;
}

export interface Language {
  name: string;
  /**
   * Relative strength: how many of the user's public repositories use this
   * language, counted by GitHub. It is an unbounded count and only meaningful
   * next to the other languages (the UI shows `weight / maxWeight` as a share).
   */
  weight: number;
}

export type Badge = 'quiet' | 'unassigned' | 'fresh';

export type ScoreSignalKey =
  | 'language'
  | 'good_first_issue'
  | 'recent_activity'
  | 'unassigned'
  | 'description';

/** One rule that contributes to a card's profile fit. */
export interface ScoreSignal {
  key: ScoreSignalKey;
  /** Short human explanation, used verbatim in the UI. */
  label: string;
  points: number;
  max: number;
}

/**
 * The arithmetic behind `IssueCard.score`, returned so the UI can explain a
 * match instead of re-deriving the rules on its own.
 */
export interface ScoreBreakdown {
  /** Sum of the signals, capped at 100. */
  total: number;
  /** True when the raw sum exceeded 100 and was capped. */
  capped: boolean;
  signals: ScoreSignal[];
}

export interface IssueCard {
  id: string;
  githubId: number;
  title: string;
  url: string;
  repoFullName: string;
  repoStars: number;
  language: string;
  labels: string[];
  bodyExcerpt: string;
  commentCount: number;
  assigned: boolean;
  createdAt: string;
  updatedAt: string;
  badges: Badge[];
  score: number;
  /** Absent on snapshots saved before the breakdown existed. */
  scoreBreakdown?: ScoreBreakdown | undefined;
}

export interface Match {
  issue: IssueCard;
  blurb: string | null;
  steps: string[] | null;
  savedAt: number;
}

export interface GitHubAccountDetails {
  publicRepos: number;
  followers: number;
  following: number;
  /** ISO date the GitHub account was created. */
  memberSince: string;
}

export interface ProfileStats {
  saved: number;
  tracked: number;
  inProgress: number;
  merged: number;
  skipped: number;
}

export interface ProfileResponse {
  login: string;
  avatarUrl: string;
  languages: Language[];
  /** Absent when GitHub could not be reached; the page omits the block. */
  account?: GitHubAccountDetails | null;
  stats?: ProfileStats | undefined;
}

export interface IssuesResponse {
  issues: IssueCard[];
  nextPage: number | null;
  page: PageInfo;
}

/** Paging metadata shared by every list endpoint. */
export interface PageInfo {
  limit: number;
  offset: number;
  /** Rows available in total for the current filter, when the source knows it. */
  total: number | null;
  /** Offset to request next, or null when this is the last page. */
  nextOffset: number | null;
}

export interface MatchesResponse {
  matches: Match[];
  page: PageInfo;
  /** Languages present in the whole shortlist, for the filter picker. */
  facets?: { languages: Array<{ name: string; count: number }> };
}

export interface SkippedResponse {
  skipped: SkippedIssue[];
  page: PageInfo;
}

export interface ContributionsResponse {
  contributions: Contribution[];
  page: PageInfo;
}

/** Contribution lifecycle, per KINDRED-PRODUCT-SPEC.md 6.5. */
export type ContributionStatus =
  | 'saved'
  | 'exploring'
  | 'in_progress'
  | 'pr_submitted'
  | 'merged'
  | 'not_pursuing';

export interface Contribution {
  issue: IssueCard;
  status: ContributionStatus;
  notes: string | null;
  pullRequestUrl: string | null;
  startedAt: number;
  updatedAt: number;
  completedAt: number | null;
  /** Checklist progress, included by the tracker list endpoint. */
  stepsDone?: number | undefined;
  stepsTotal?: number | undefined;
}

export interface SkippedIssue {
  issue: IssueCard;
  skippedAt: number;
}

export interface ContributionStep {
  id: string;
  title: string;
  completed: boolean;
  position: number;
  updatedAt: number;
  /** 'plan' when seeded or regenerated, 'user' when the user added it. */
  source: 'plan' | 'user';
  /** True when the user renamed a plan step, so regeneration warns first. */
  edited: boolean;
}

export interface ContributionPlan {
  summary: string;
  generatedAt: number | null;
  /** 'ai', 'template' or 'saved' — never presented as anything else. */
  source: string;
}

export interface ContributionEvent {
  id: string;
  eventType: string;
  fromValue: string | null;
  toValue: string | null;
  actor: 'user' | 'github_sync';
  createdAt: number;
}

export interface ContributionDetail {
  contribution: Contribution;
  steps: ContributionStep[];
  events: ContributionEvent[];
  plan: ContributionPlan | null;
}


// Kindred project directory and optional GitHub Projects V2 integration.
export type ProjectCategory =
  | 'developer-tools'
  | 'web'
  | 'mobile'
  | 'ai-data'
  | 'infrastructure'
  | 'education'
  | 'community'
  | 'other'

export interface KindredProject {
  id: string
  slug: string
  ownerLogin: string
  name: string
  tagline: string
  description: string
  category: ProjectCategory
  websiteUrl: string | null
  repoFullName: string
  repoUrl: string
  defaultBranch: string
  primaryLanguage: string | null
  licenseSpdx: string | null
  stars: number
  forks: number
  openIssues: number
  topics: string[]
  skills: string[]
  contributionTypes: string[]
  createdAt: number
  publishedAt: number | null
  maintainerRole: 'owner' | 'maintainer' | null
  githubProject: LinkedGitHubProject | null
  /** How new contributors can join. Configured by maintainers. */
  joiningPolicy: JoiningPolicy
  contributionGuidelines: string | null
  communityLinks: CommunityLink[]
}

export type JoiningPolicy = 'open' | 'approval' | 'invitation'

export const INTEREST_AREA_KEYS = [
  'frontend', 'backend', 'full-stack', 'mobile', 'devops', 'ai-ml',
  'documentation', 'testing', 'design', 'community',
] as const

export type InterestArea = (typeof INTEREST_AREA_KEYS)[number]

export type ExperienceLevel = 'beginner' | 'intermediate' | 'advanced' | 'expert'

export type MembershipStatus = 'pending' | 'active' | 'declined' | 'left' | 'removed'

export interface CommunityLink {
  type: 'discord' | 'slack' | 'discussions' | 'docs' | 'forum' | 'other'
  label: string
  url: string
}

/** One customizable onboarding checklist item, defined by the maintainer. */
export interface OnboardingItem {
  id: string
  label: string
}

export interface ProjectMembership {
  id: string
  userId: string
  projectId: string
  status: MembershipStatus
  interestAreas: InterestArea[]
  experienceLevel: ExperienceLevel | null
  introduction: string | null
  /** Opt-in: shown on the project's public page only when true. */
  isPublic: boolean
  requestedAt: number | null
  joinedAt: number | null
  createdAt: number
}

/** A membership row as the maintainer sees it, including the applicant. */
export interface ProjectMember extends ProjectMembership {
  userLogin: string
}

export interface ProjectFollow {
  projectId: string
  notificationsEnabled: boolean
  createdAt: number
}

export type InvitationStatus = 'pending' | 'accepted' | 'declined' | 'revoked' | 'expired'

export interface ProjectInvitation {
  id: string
  projectId: string
  invitedLogin: string
  invitedBy: string
  status: InvitationStatus
  expiresAt: number
  createdAt: number
  acceptedAt: number | null
}

/** Everything the project page needs to render the viewer's relationship. */
export interface ProjectMembershipContext {
  policy: JoiningPolicy
  membership: ProjectMembership | null
  follow: ProjectFollow | null
  /** A pending invitation addressed to the viewer, if any. */
  invitation: { id: string; projectName: string; expiresAt: number } | null
}

/** A contributor workspace as the active member sees it. */
export interface ContributorWorkspace {
  project: KindredProject
  membership: ProjectMembership
  onboarding: Array<OnboardingItem & { completedAt: number | null }>
  activity: {
    joinedAt: number
    savedIssues: number
    inProgressIssues: number
    /** Null when the data source is not integrated; never invented. */
    pullRequestsSubmitted: number | null
    pullRequestsMerged: number | null
  }
}

/** Current membership configuration, as the maintainer settings editor reads it. */
export interface MembershipSettings {
  joiningPolicy: JoiningPolicy
  contributionGuidelines: string | null
  communityLinks: CommunityLink[]
  onboardingItems: OnboardingItem[]
}

/** Maintainer-facing membership overview for one project. */
export interface MembershipOverview {
  policy: JoiningPolicy
  totalActiveMembers: number
  pendingRequests: number
  newMembers30d: number
  byExperienceLevel: Array<{ level: ExperienceLevel; count: number }>
  byInterestArea: Array<{ area: InterestArea; count: number }>
  publicMembers: number
}

/** Public-safe member row for the project's public page (opt-in only). */
export interface PublicProjectMember {
  login: string
  joinedAt: number
  interestAreas: InterestArea[]
}

export interface ProjectListResponse {
  projects: KindredProject[]
  total: number
  page: PageInfo
  /** Languages present across every published project, for the filter picker. */
  facets?: { languages: Array<{ name: string; count: number }> }
}

export interface ProjectIssuesResponse {
  issues: ProjectIssue[]
  page: PageInfo
  /** Labels present across the repository's open issues, for the filter picker. */
  facets?: { labels: Array<{ name: string; count: number }> }
}

export interface LinkedGitHubProject {
  id: string
  title: string
  url: string
  number: number
}

export interface ProjectRepositoryVerification {
  id: string
  nodeId: string
  name: string
  fullName: string
  url: string
  description: string | null
  defaultBranch: string
  language: string | null
  licenseSpdx: string | null
  stars: number
  forks: number
  openIssues: number
  topics: string[]
  ownerLogin: string
  ownerAvatarUrl: string
  permission: 'ADMIN' | 'MAINTAIN' | 'WRITE'
  isArchived: boolean
  isPrivate: boolean
}

export interface ProjectIssue {
  id: string
  number: number
  title: string
  url: string
  state: 'OPEN' | 'CLOSED'
  bodyExcerpt: string
  labels: string[]
  comments: number
  updatedAt: string
  isPullRequest: boolean
}

export interface GitHubProjectBoard {
  id: string
  title: string
  number: number
  url: string
  shortDescription: string | null
  ownerLogin: string
  isPublic: boolean
  isClosed: boolean
  canUpdate: boolean
}

export interface GitHubProjectBoardItem {
  id: string
  title: string
  url: string | null
  repository: string | null
  number: number | null
  state: string | null
  status: string | null
  contentType: 'Issue' | 'PullRequest' | 'DraftIssue' | 'Other'
}

export interface GitHubProjectBoardDetail {
  id: string
  title: string
  url: string
  statusField: { id: string; name: string; options: Array<{ id: string; name: string }> } | null
  items: GitHubProjectBoardItem[]
}
