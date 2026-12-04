import { z } from 'zod'

export const BadgeSchema = z.enum(['ghost', 'cursed', 'fresh'])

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
})

export const SwipeBodySchema = z.object({
  issue: IssueCardSchema,
  direction: z.enum(['right', 'left']),
})

export type SwipeBody = z.infer<typeof SwipeBodySchema>
