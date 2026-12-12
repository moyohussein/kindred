import { Link, useParams } from 'react-router-dom'
import { Button } from '@ui-sdk/react/button'
import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import { AppLayout } from '../components/AppLayout'
import { flattenPages } from '../api/queries'
import { useProjectIssuesQuery, useProjectQuery } from '../api/projects'
import { useOnboardingMutation, useWorkspaceQuery } from '../api/membership'
import { EXPERIENCE_LEVEL_LABELS, INTEREST_AREA_LABELS } from '../lib/membershipState'
import type { ContributorWorkspace } from '../../shared/types'

function readableError(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

function OverviewCard({ workspace }: { workspace: ContributorWorkspace }) {
  const { project, membership } = workspace
  return (
    <section className="project-manage-card">
      <div className="project-card-section-heading">
        <div>
          <p className="overline">PROJECT OVERVIEW</p>
          <h2>About {project.name}</h2>
        </div>
        <Link to={`/projects/${project.slug}`} className="project-text-link">Public project page</Link>
      </div>
      <p className="project-about-copy">{project.description}</p>
      <div className="project-detail-meta">
        <a href={project.repoUrl} target="_blank" rel="noreferrer">{project.repoFullName} ↗</a>
        <span>Maintained by <a href={`https://github.com/${project.ownerLogin}`} target="_blank" rel="noreferrer">@{project.ownerLogin}</a></span>
        <span>Member since {membership.joinedAt ? new Date(membership.joinedAt).toLocaleDateString() : 'today'}</span>
      </div>
      {project.skills.length > 0 && (
        <div className="project-detail-subsection">
          <h3>Technologies</h3>
          <div className="project-chip-row">
            {project.skills.map((skill) => <span className="project-chip project-chip-language" key={skill}>{skill}</span>)}
          </div>
        </div>
      )}
      {project.contributionGuidelines && (
        <div className="project-detail-subsection">
          <h3>Contribution guidelines</h3>
          <p className="project-about-copy">{project.contributionGuidelines}</p>
        </div>
      )}
      {project.communityLinks.length > 0 && (
        <div className="project-detail-subsection">
          <h3>Community</h3>
          <div className="project-chip-row">
            {project.communityLinks.map((link) => (
              <a className="project-chip project-community-link" key={link.url} href={link.url} target="_blank" rel="noreferrer">{link.label} ↗</a>
            ))}
          </div>
        </div>
      )}
      {membership.interestAreas.length > 0 && (
        <div className="project-detail-subsection">
          <h3>Your areas of interest</h3>
          <div className="project-chip-row">
            {membership.interestAreas.map((area) => <span className="project-chip" key={area}>{INTEREST_AREA_LABELS[area] ?? area}</span>)}
          </div>
        </div>
      )}
      {membership.experienceLevel && (
        <div className="project-detail-subsection">
          <h3>Your experience level</h3>
          <p className="project-muted-copy">{EXPERIENCE_LEVEL_LABELS[membership.experienceLevel] ?? membership.experienceLevel}</p>
        </div>
      )}
    </section>
  )
}

function OnboardingCard({ workspace }: { workspace: ContributorWorkspace }) {
  const onboardingMutation = useOnboardingMutation(workspace.project.id)
  const done = workspace.onboarding.filter((item) => item.completedAt !== null).length
  const total = workspace.onboarding.length

  return (
    <section className="project-manage-card">
      <div className="project-card-section-heading">
        <div>
          <p className="overline">GETTING STARTED</p>
          <h2>Onboarding checklist</h2>
          <p>{total === 0 ? 'The maintainers have not customized a checklist yet.' : `${done} of ${total} complete`}</p>
        </div>
        <span className="project-membership-badge project-membership-badge-active">{total === 0 ? '—' : `${Math.round((done / Math.max(total, 1)) * 100)}%`}</span>
      </div>
      {total === 0 ? (
        <p className="project-muted-copy">Check back soon, or jump straight into the contribution opportunities below.</p>
      ) : (
        <ul className="project-onboarding-list">
          {workspace.onboarding.map((item, index) => {
            const completed = item.completedAt !== null
            return (
              <li className="project-onboarding-item" key={item.id}>
                <label className="project-checkbox-label">
                  <Checkbox
                    checked={completed}
                    disabled={onboardingMutation.isPending}
                    onCheckedChange={() => void onboardingMutation.mutateAsync({ itemId: item.id, completed: !completed })}
                  >
                    <CheckboxIndicator><span aria-hidden="true">✓</span></CheckboxIndicator>
                  </Checkbox>
                  <span className={completed ? 'project-onboarding-done' : undefined}>
                    {index + 1}. {item.label}
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
      )}
      {onboardingMutation.isError && <p className="project-form-error" role="alert">{readableError(onboardingMutation.error)}</p>}
      <p className="project-muted-copy">Tick an item only when you have actually done it. Your progress is saved to your membership.</p>
    </section>
  )
}

function ActivityCard({ workspace }: { workspace: ContributorWorkspace }) {
  const { activity } = workspace
  return (
    <section className="project-manage-card">
      <div className="project-card-section-heading">
        <div>
          <p className="overline">YOUR ACTIVITY</p>
          <h2>Personal progress</h2>
        </div>
      </div>
      <div className="project-detail-stats project-workspace-activity">
        <div><span>Member since</span><strong>{activity.joinedAt ? new Date(activity.joinedAt).toLocaleDateString() : 'Today'}</strong></div>
        <div><span>Issues saved</span><strong>{activity.savedIssues}</strong></div>
        <div><span>Issues in progress</span><strong>{activity.inProgressIssues}</strong></div>
        <div><span>Pull requests submitted</span><strong>{activity.pullRequestsSubmitted ?? 'Not tracked'}</strong></div>
        <div><span>Pull requests merged</span><strong>{activity.pullRequestsMerged ?? 'Not tracked'}</strong></div>
        <div><span>Onboarding</span><strong>{workspace.onboarding.filter((item) => item.completedAt !== null).length} of {workspace.onboarding.length || 0}</strong></div>
      </div>
      <p className="project-muted-copy">
        Issue counts come from your Kindred contribution tracker, which you record yourself.
        {' '}Pull request counts are never invented — they show "Not tracked" until this project is integrated.
      </p>
    </section>
  )
}

function OpportunitiesCard({ slug, repoUrl, enabled }: { slug: string; repoUrl: string; enabled: boolean }) {
  const issuesQuery = useProjectIssuesQuery(slug, {}, enabled)
  const issues = flattenPages(issuesQuery.data, (page) => page.issues)
  return (
    <section className="project-manage-card">
      <div className="project-card-section-heading">
        <div>
          <p className="overline">CONTRIBUTION OPPORTUNITIES</p>
          <h2>Open issues</h2>
          <p>Live from the repository. Save issues from the project page to build a plan.</p>
        </div>
        <a href={`${repoUrl}/issues`} target="_blank" rel="noreferrer" className="project-text-link">All GitHub issues ↗</a>
      </div>
      {issuesQuery.isPending && <div className="project-loading" role="status">Loading open issues…</div>}
      {issuesQuery.isError && <div className="project-inline-error" role="alert">{readableError(issuesQuery.error)}</div>}
      {!issuesQuery.isPending && !issuesQuery.isError && issues.length === 0 && (
        <p className="project-muted-copy">No open issues were found in this repository right now.</p>
      )}
      <div className="project-issue-list">
        {issues.map((issue) => (
          <article className="project-issue-row" key={issue.id}>
            <div className="project-issue-icon" aria-hidden="true">#</div>
            <div className="project-issue-copy">
              <a href={issue.url} target="_blank" rel="noreferrer">{issue.title}</a>
              <span>#{issue.number} · Updated {new Date(issue.updatedAt).toLocaleDateString()} · {issue.comments} {issue.comments === 1 ? 'comment' : 'comments'}</span>
              <div className="project-chip-row">{issue.labels.slice(0, 3).map((label) => <span className="project-chip" key={label}>{label}</span>)}</div>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}

export function ProjectWorkspace() {
  const { slug = '' } = useParams()
  const projectQuery = useProjectQuery(slug)
  const project = projectQuery.data?.project
  const workspaceQuery = useWorkspaceQuery(project?.id, project !== undefined)
  const workspace = workspaceQuery.data

  if (projectQuery.isPending || (project !== undefined && workspaceQuery.isPending)) {
    return <AppLayout section="Project workspace"><div className="project-loading" role="status">Loading your workspace…</div></AppLayout>
  }

  if (projectQuery.isError || !project) {
    return (
      <AppLayout section="Project workspace">
        <div className="project-error project-error-block" role="alert">
          <div><h2>Project could not be loaded.</h2><p>{readableError(projectQuery.error)}</p></div>
          <Button type="button" onClick={() => void projectQuery.refetch()}>Try again</Button>
          <Link to="/projects/mine">Back to my projects</Link>
        </div>
      </AppLayout>
    )
  }

  if (workspaceQuery.isError || !workspace) {
    const notMember = workspaceQuery.error instanceof Error
      && /member|join|403|forbidden|authorized/i.test(workspaceQuery.error.message)
    return (
      <AppLayout section="Project workspace">
        <div className="project-error project-error-block" role="alert">
          <div>
            <h2>{notMember ? 'This workspace is for project members.' : 'Your workspace could not be loaded.'}</h2>
            <p>{notMember ? 'Join the project first, then return here.' : readableError(workspaceQuery.error)}</p>
          </div>
          <div className="project-form-actions">
            <Link to={`/projects/${project.slug}`} className="kindred-button kindred-button-primary">Back to the project page</Link>
            {!notMember && <Button type="button" onClick={() => void workspaceQuery.refetch()}>Try again</Button>}
          </div>
        </div>
      </AppLayout>
    )
  }

  return (
    <AppLayout section="Project workspace">
      <div className="project-detail-page">
        <Link to={`/projects/${project.slug}`} className="project-back-link">← Project page</Link>
        <header className="project-detail-hero">
          <div className="project-detail-avatar" aria-hidden="true">{project.name.slice(0, 1).toUpperCase()}</div>
          <div className="project-detail-heading">
            <p className="overline">CONTRIBUTOR WORKSPACE</p>
            <h1>{project.name}</h1>
            <p className="project-detail-tagline">{project.tagline}</p>
          </div>
          <div className="project-detail-actions">
            <Link to="/contributions" className="kindred-button kindred-button-secondary">My contributions</Link>
            <Link to={`/projects/${project.slug}/members`} className="kindred-button kindred-button-secondary">Members</Link>
          </div>
        </header>

        <div className="project-detail-grid">
          <div className="project-detail-main">
            <OnboardingCard workspace={workspace} />
            <OpportunitiesCard slug={project.slug} repoUrl={project.repoUrl} enabled />
            <ActivityCard workspace={workspace} />
          </div>
          <aside className="project-detail-aside">
            <OverviewCard workspace={workspace} />
          </aside>
        </div>
      </div>
    </AppLayout>
  )
}
