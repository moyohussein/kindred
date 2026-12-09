import { z } from 'zod'
import type { Language } from '../../shared/types'

/** Deepest page the public API will fetch; deeper pages are rarely useful. */
export const MAX_PUBLIC_PAGE = 5

const languageList = z
  .string()
  .min(1)
  .refine(
    (value) => {
      const parts = value.split(',').map((part) => part.trim())
      return (
        parts.length >= 1 &&
        parts.length <= 3 &&
        parts.every((part) => part.length > 0 && part.length <= 50)
      )
    },
    { message: 'must be 1–3 comma-separated language names, each ≤ 50 chars' },
  )

export const PublicIssuesQuerySchema = z.object({
  /** Languages to search, 1–3, most important first. */
  lang: languageList,
  page: z.coerce.number().int().min(1).max(MAX_PUBLIC_PAGE).default(1),
  /** Pinned so paging is stable; the signed-in feed alternates instead. */
  label: z.enum(['good-first-issue', 'help-wanted']).default('good-first-issue'),
  /** Languages to rank against. Defaults to `lang` when omitted. */
  profile: languageList.optional(),
})

export type PublicIssuesQuery = z.infer<typeof PublicIssuesQuerySchema>

export function splitLanguages(value: string): string[] {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .slice(0, 3)
}

/** A language list, in the order given, as a scoring profile. */
export function toProfile(names: string[]): Language[] {
  return names.map((name) => ({ name, weight: 0 }))
}

type PublicIssuesParams =
  | {
      ok: true
      value: {
        langs: string[]
        page: number
        label: 'good-first-issue' | 'help-wanted'
        profileNames: string[]
        /** False when the caller did not ask for a specific ranking profile. */
        profileProvided: boolean
      }
    }
  | { ok: false; details: unknown }

export function readPublicIssuesQuery(params: URLSearchParams): PublicIssuesParams {
  const parsed = PublicIssuesQuerySchema.safeParse({
    lang: params.get('lang') ?? '',
    page: params.get('page') ?? undefined,
    label: params.get('label') ?? undefined,
    profile: params.get('profile') ?? undefined,
  })

  if (!parsed.success) return { ok: false, details: parsed.error.flatten() }

  return {
    ok: true,
    value: {
      langs: splitLanguages(parsed.data.lang),
      page: parsed.data.page,
      label: parsed.data.label,
      profileNames: parsed.data.profile
        ? splitLanguages(parsed.data.profile)
        : splitLanguages(parsed.data.lang),
      profileProvided: parsed.data.profile !== undefined,
    },
  }
}
