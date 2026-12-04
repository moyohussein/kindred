import { m, type MotionStyle, type MotionValue, useTransform } from 'framer-motion'
import type { IssueCard as IssueCardType } from '../../shared/types'
import { Badge } from './Badge'

interface IssueCardProps {
  issue: IssueCardType
  style?: MotionStyle
  dragX: MotionValue<number>
}

function timeAgo(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Recently updated'

  const days = Math.max(0, Math.floor((Date.now() - date.getTime()) / 86_400_000))
  if (days === 0) return 'Updated today'
  if (days === 1) return 'Updated yesterday'
  if (days < 30) return `Updated ${days}d ago`
  const months = Math.floor(days / 30)
  if (months < 12) return `Updated ${months}mo ago`
  return `Updated ${Math.floor(months / 12)}y ago`
}

function repoInitials(repoFullName: string): string {
  const repo = repoFullName.split('/').at(-1) ?? repoFullName
  return repo.slice(0, 2)
}

export function IssueCard({ issue, style, dragX }: IssueCardProps) {
  const saveOpacity = useTransform(dragX, [60, 120], [0, 1])
  const passOpacity = useTransform(dragX, [-120, -60], [1, 0])
  const [owner, repository] = issue.repoFullName.split('/')
  const keyLabel = issue.labels.find((label) =>
    ['good first issue', 'help wanted', 'documentation'].includes(label.toLowerCase()),
  )

  return (
    <m.article
      {...(style !== undefined ? { style } : {})}
      className="issue-card"
      aria-label={`Issue: ${issue.title}`}
    >
      <m.span style={{ opacity: saveOpacity }} className="swipe-stamp save" aria-hidden="true">Save</m.span>
      <m.span style={{ opacity: passOpacity }} className="swipe-stamp skip" aria-hidden="true">Pass</m.span>

      <div className="issue-top">
        <span className="repo-avatar" aria-hidden="true">{repoInitials(issue.repoFullName)}</span>
        <div className="repo-details">
          <div className="repo-path"><strong>{owner}</strong>{repository ? ` / ${repository}` : ''}</div>
          <div className="repo-stats">
            <span className="repo-stat">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
              </svg>
              {timeAgo(issue.updatedAt)}
            </span>
          </div>
        </div>
        {keyLabel && <span className="issue-kind">{keyLabel}</span>}
      </div>

      <div className="issue-tags">
        <span className="tag tag-language">{issue.language}</span>
        {issue.badges.map((badge) => <Badge key={badge} type={badge} />)}
      </div>

      <h2 className="issue-title">{issue.title}</h2>
      <p className="issue-description">{issue.bodyExcerpt || 'No issue description was provided. Open the GitHub discussion to review the full context.'}</p>

      <div className="issue-meta">
        <div>
          <span className="meta-label">Discussion</span>
          <span className="meta-value">{issue.commentCount} {issue.commentCount === 1 ? 'comment' : 'comments'}</span>
        </div>
        <div>
          <span className="meta-label">Assignee</span>
          <span className="meta-value">{issue.assigned ? 'Assigned' : 'Unassigned'}</span>
        </div>
        <div>
          <span className="meta-label">Status</span>
          <span className="meta-value status-open">Open issue</span>
        </div>
      </div>

      <div className="issue-fit">
        <div className="fit-label">
          <span className="fit-score">{issue.score}</span>
          <span>Match score</span>
        </div>
        <span className="fit-reason">Based on your GitHub profile</span>
      </div>
    </m.article>
  )
}
