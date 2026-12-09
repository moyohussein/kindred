import type { ContributionStatus } from '../../shared/types'

/** Display order used by the tracker groups and the saved-issue cards. */
export const STATUS_ORDER: ContributionStatus[] = [
  'exploring',
  'in_progress',
  'pr_submitted',
  'merged',
  'saved',
  'not_pursuing',
]

export const STATUS_LABELS: Record<ContributionStatus, string> = {
  saved: 'Saved',
  exploring: 'Exploring',
  in_progress: 'In progress',
  pr_submitted: 'PR submitted',
  merged: 'Merged',
  not_pursuing: 'Not pursuing',
}
