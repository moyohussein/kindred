import type { Badge as BadgeType } from '../../shared/types'

interface BadgeProps {
  type: BadgeType
}

const BADGE_CONFIG = {
  ghost: {
    label: 'Quiet',
    title: 'No activity for more than 90 days',
    className: 'tag-neutral',
  },
  cursed: {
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
  const { label, title, className } = BADGE_CONFIG[type]

  return (
    <span className={`tag ${className}`} title={title}>
      {label}
    </span>
  )
}
