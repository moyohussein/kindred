import type { Badge as BadgeType } from '../../shared/types'

interface BadgeProps {
  type: BadgeType
}

const BADGE_CONFIG = {
  quiet: {
    label: 'Quiet',
    title: 'No activity for more than 90 days',
    className: 'tag-neutral',
  },
  unassigned: {
    label: 'Unassigned',
    title: 'No comments and no assignee',
    className: 'tag-good',
  },
  fresh: {
    label: 'Recently opened',
    title: 'Opened within the last 14 days',
    className: 'tag-fresh',
  },
} as const satisfies Record<BadgeType, {
  label: string
  title: string
  className: string
}>

export function Badge({ type }: BadgeProps) {
  // Saved issues keep the badge codes they were stored with, so a row from an
  // older vocabulary must render nothing rather than crash the card.
  const config: (typeof BADGE_CONFIG)[BadgeType] | undefined = BADGE_CONFIG[type]
  if (config === undefined) return null
  const { label, title, className } = config

  return (
    <span className={`tag ${className}`} title={title}>
      {label}
    </span>
  )
}
