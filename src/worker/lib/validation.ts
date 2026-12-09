import { z } from 'zod'

export const BadgeSchema = z.enum(['quiet', 'unassigned', 'fresh'])

export const ScoreSignalSchema = z.object({
  key: z.enum(['language', 'good_first_issue', 'recent_activity', 'unassigned', 'description']),
  label: z.string(),
  points: z.number(),
  max: z.number(),
})

export const ScoreBreakdownSchema = z.object({
  total: z.number().min(0).max(100),
  capped: z.boolean(),
  signals: z.array(ScoreSignalSchema),
})

export const IssueCardSchema = z.object({
  id: z.string().min(1),
  githubId: z.number().int(),
  title: z.string().min(1),
  url: z.string().url(),
  repoFullName: z.string().min(1),
  repoStars: z.number().int().min(0),
  language: z.string(),
  labels: z.array(z.string()),
  bodyExcerpt: z.string(),
  commentCount: z.number().int().min(0),
  assigned: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  badges: z.array(BadgeSchema),
  score: z.number().min(0).max(100),
  // Optional so snapshots saved before the breakdown existed still validate.
  scoreBreakdown: ScoreBreakdownSchema.optional(),
})

export const SwipeBodySchema = z.object({
  issue: IssueCardSchema,
  direction: z.enum(['right', 'left']),
})

export type SwipeBody = z.infer<typeof SwipeBodySchema>

export const ContributionStatusSchema = z.enum([
  'saved',
  'exploring',
  'in_progress',
  'pr_submitted',
  'merged',
  'not_pursuing',
])

// Starting a contribution from a saved issue. The status is optional so the UI
// can offer "Start exploring" (default) and "Start work" directly.
export const CreateContributionSchema = z.object({
  issueId: z.string().min(1),
  status: ContributionStatusSchema.default('exploring'),
})

// Only https GitHub pull-request URLs are accepted as a linked PR.
export const PullRequestUrlSchema = z
  .string()
  .url()
  .refine(
    (value) => /^https:\/\/(www\.)?github\.com\/[^/]+\/[^/]+\/pull\/\d+$/.test(value),
    { message: 'must be a GitHub pull request URL' },
  )

export const UpdateContributionSchema = z
  .object({
    status: ContributionStatusSchema.optional(),
    pullRequestUrl: PullRequestUrlSchema.nullable().optional(),
    notes: z.string().max(4000).nullable().optional(),
  })
  .refine(
    (value) =>
      value.status !== undefined ||
      value.pullRequestUrl !== undefined ||
      value.notes !== undefined,
    { message: 'at least one field is required' },
  )

const StepTitleSchema = z.string().trim().min(1).max(300)

export const CreateStepSchema = z.object({
  title: StepTitleSchema,
})

export const UpdateStepSchema = z
  .object({
    title: StepTitleSchema.optional(),
    completed: z.boolean().optional(),
    position: z.number().int().min(0).max(1000).optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.completed !== undefined ||
      value.position !== undefined,
    { message: 'at least one field is required' },
  )

// Reordering rewrites every position in one call so the list can never be
// left with duplicate or conflicting ordering.
export const ReorderStepsSchema = z.object({
  stepIds: z.array(z.string().min(1)).min(1).max(100),
})

// Regenerating replaces plan steps; the client must confirm when the user has
// edited them (spec 6.6 section 3).
export const RegeneratePlanSchema = z.object({
  confirm: z.boolean().optional(),
})
