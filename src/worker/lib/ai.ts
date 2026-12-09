import { z, ZodError } from 'zod'
import type { IssueCard, Language } from '../../shared/types'

export const AI_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct'

const BlurbSchema = z.object({
  blurb: z.string().min(1),
  steps: z.array(z.string().min(1)).min(3).max(5),
})

export interface BlurbResult {
  blurb: string
  steps: string[]
  /** Whether the model answered or the local template was used. */
  source: 'ai' | 'template'
}

const SYSTEM_PROMPT = `You are a helpful assistant. Respond ONLY with valid JSON matching this schema: {"blurb": string, "steps": string[]}. No markdown, no prose outside the JSON.`

function buildUserPrompt(issue: IssueCard, userLangs: Language[]): string {
  const topLangs = userLangs
    .slice(0, 3)
    .map((l) => l.name)
    .join(', ')

  return [
    `Issue title: ${issue.title}`,
    `Repo: ${issue.repoFullName}`,
    `Labels: ${issue.labels.join(', ')}`,
    `Language: ${issue.language}`,
    `Body excerpt: ${issue.bodyExcerpt.slice(0, 300)}`,
    `User's top languages: ${topLangs}`,
    '',
    'Write a blurb (max 60 words) explaining why this issue is a good fit for this developer, and 3-5 concrete first steps to start contributing.',
  ].join('\n')
}

function extractText(response: unknown): string {
  if (typeof response === 'string') return response
  if (response !== null && typeof response === 'object') {
    const candidate = (response as { response?: unknown }).response
    if (typeof candidate === 'string') return candidate
  }
  return ''
}

function truncateBlurb(blurb: string): string {
  const words = blurb.split(/\s+/)
  if (words.length <= 60) return blurb
  return words.slice(0, 60).join(' ') + '…'
}

export async function generateBlurb(
  issue: IssueCard,
  userLangs: Language[],
  ai: Ai,
): Promise<BlurbResult> {
  const timeout = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('AI timeout')), 8000)
  })

  try {
    const response: unknown = await Promise.race([
      ai.run(AI_MODEL, {
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: buildUserPrompt(issue, userLangs) },
        ],
      }),
      timeout,
    ])

    const text = extractText(response)
    const jsonMatch = text.match(/\{[\s\S]*\}/)
    if (!jsonMatch) throw new Error('No JSON in response')

    const parsed = BlurbSchema.parse(JSON.parse(jsonMatch[0]))

    return {
      blurb: truncateBlurb(parsed.blurb),
      steps: [...parsed.steps],
      source: 'ai',
    }
  } catch (error) {
    // A timeout or an off-schema answer is expected on the free model and the
    // template covers it. Anything else (bad binding, revoked model access) is
    // a real configuration problem, so leave a trace in the Worker logs.
    const message = error instanceof Error ? error.message : String(error)
    if (message !== 'AI timeout' && !(error instanceof ZodError)) {
      console.error('generateBlurb: falling back to the template', message)
    }
    return { ...templateBlurb(issue, userLangs), source: 'template' }
  }
}

export function templateBlurb(
  issue: IssueCard,
  userLangs: Language[],
): Omit<BlurbResult, 'source'> {
  const lang = issue.language || userLangs[0]?.name || 'your language'
  const topLabel = issue.labels[0] || 'help wanted'
  const assignedText = issue.assigned
    ? 'has an assignee'
    : 'is awaiting a contributor'

  return {
    blurb: `This ${lang} issue aligns with your skills. It's labeled "${topLabel}" and ${assignedText} — a solid place to start.`,
    steps: [
      `Read the issue description and linked discussion on ${issue.repoFullName}.`,
      'Clone the repository and run the existing tests locally.',
      'Look for a related test file or component to understand the expected behavior.',
    ],
  }
}
