import { useMemo, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@ui-sdk/react/button'
import { Input } from '@ui-sdk/react/input'
import { Textarea } from '@ui-sdk/react/textarea'
import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { AppLayout } from '../components/AppLayout'
import { MembershipPanel } from '../components/MembershipPanel'
import { flattenPages } from '../api/queries'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import {
  useAddIssueToGitHubProjectMutation,
  useAttachGitHubProjectBoardMutation,
  useDetachGitHubProjectBoardMutation,
  useGitHubProjectBoardItemsQuery,
  useGitHubProjectBoardsQuery,
  useProjectIssuesQuery,
  useProjectQuery,
  useUpdateGitHubProjectStatusMutation,
  useUpdateProjectMutation,
} from '../api/projects'
import type { KindredProject } from '../../shared/types'
import { ApiError } from '../api/client'

const CATEGORY_OPTIONS: Array<[string, string]> = [
  ['developer-tools', 'Developer tools'],
  ['web', 'Web'],
  ['mobile', 'Mobile'],
  ['ai-data', 'AI & data'],
  ['infrastructure', 'Infrastructure'],
  ['education', 'Education'],
  ['community', 'Community'],
  ['other', 'Other'],
]

function readableError(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

/** A timestamp saved without a real value must not render as 01/01/1970. */
function formatCreated(createdAt: number): string {
  if (!Number.isFinite(createdAt) || createdAt <= 0) return ''
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) return ''
  return ` Listing created ${date.toLocaleDateString()}.`
}

function needsGitHubProjectPermissions(error: unknown): boolean {
  return error instanceof ApiError
    && error.status === 403
    && error.message.includes('additional GitHub permissions')
}

function ProjectDetailSkeleton() {
  return <div className="project-loading" role="status">Loading project details…</div>
}

function ProjectEditForm({ project, onClose }: { project: KindredProject; onClose: () => void }) {
  const updateMutation = useUpdateProjectMutation(project.id)
  const [name, setName] = useState(project.name)
  const [tagline, setTagline] = useState(project.tagline)
  const [description, setDescription] = useState(project.description)
  const [category, setCategory] = useState(project.category)
  const [websiteUrl, setWebsiteUrl] = useState(project.websiteUrl ?? '')
  const [skills, setSkills] = useState(project.skills.join(', '))
  const [contributionTypes, setContributionTypes] = useState(project.contributionTypes)
  const [error, setError] = useState('')

  const types: Array<[string, string]> = [
    ['features', 'Features'], ['bug-fixes', 'Bug fixes'], ['documentation', 'Documentation'],
    ['testing', 'Testing'], ['design', 'Design'], ['accessibility', 'Accessibility'], ['translations', 'Translations'],
  ]

  function toggle(value: string) {
    setContributionTypes((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value])
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    try {
      await updateMutation.mutateAsync({
        name, tagline, description, category, websiteUrl,
        skills: [...new Set(skills.split(',').map((item) => item.trim()).filter(Boolean))].slice(0, 12),
        contributionTypes,
      })
      onClose()
    } catch (cause) {
      setError(readableError(cause))
    }
  }

  return (
    <section className="project-manage-card">
      <div className="project-card-section-heading">
        <div><p className="overline">PROJECT PROFILE</p><h2>Edit listing</h2></div>
        <Button type="button" className="project-text-link" onClick={onClose}>Close</Button>
      </div>
      <form className="project-registration-form" onSubmit={(event) => void save(event)}>
        <Field className="project-field"><FieldLabel>Project name</FieldLabel><Input className="project-input" value={name} onValueChange={setName} required maxLength={80} /></Field>
        <Field className="project-field"><FieldLabel>One-line introduction</FieldLabel><Input className="project-input" value={tagline} onValueChange={setTagline} minLength={10} maxLength={140} required /></Field>
        <Field className="project-field"><FieldLabel>Description</FieldLabel><Textarea className="project-input project-textarea" value={description} onValueChange={setDescription} rows={4} minLength={40} maxLength={2000} required /></Field>
        <div className="project-form-grid">
          <Field className="project-field">
            <FieldLabel>Category</FieldLabel>
            <Select
              items={CATEGORY_OPTIONS.map(([value, label]) => ({ value, label }))}
              value={category}
              onValueChange={(next) => { if (typeof next === 'string') setCategory(next as KindredProject['category']) }}
            >
              <SelectTrigger className="project-input project-select"><SelectValue /></SelectTrigger>
              <SelectContent />
            </Select>
          </Field>
          <Field className="project-field"><FieldLabel>Website</FieldLabel><Input className="project-input" type="url" value={websiteUrl} onValueChange={setWebsiteUrl} placeholder="https://" /></Field>
        </div>
        <Field className="project-field"><FieldLabel>Skills and technologies</FieldLabel><Input className="project-input" value={skills} onValueChange={setSkills} /></Field>
        <fieldset className="project-checkbox-fieldset"><legend className="project-field-label">Contribution types</legend><div className="project-checkbox-grid">{types.map(([value,label]) => <label className="project-checkbox-label" key={value}><Checkbox checked={contributionTypes.includes(value)} onCheckedChange={() => toggle(value)}><CheckboxIndicator><span aria-hidden="true">✓</span></CheckboxIndicator></Checkbox><span>{label}</span></label>)}</div></fieldset>
        {error && <p className="project-form-error" role="alert">{error}</p>}
        <div className="project-form-actions"><Button className="kindred-button kindred-button-secondary" type="button" onClick={onClose}>Cancel</Button><Button className="kindred-button kindred-button-primary" disabled={updateMutation.isPending} type="submit">{updateMutation.isPending ? 'Saving…' : 'Save changes'}</Button></div>
      </form>
    </section>
  )
}

export function ProjectDetail() {
  const { slug = '' } = useParams()
  const { data, isPending, isError, error, refetch } = useProjectQuery(slug)
  const project = data?.project
  const isMaintainer = project?.maintainerRole !== null && project?.maintainerRole !== undefined
  const [issueQuery, setIssueQuery] = useState('')
  const [issueLabel, setIssueLabel] = useState('all')
  const debouncedIssueQuery = useDebouncedValue(issueQuery, 300)
  const issuesQuery = useProjectIssuesQuery(
    slug,
    { q: debouncedIssueQuery, label: issueLabel },
    project !== undefined,
  )
  const boardsQuery = useGitHubProjectBoardsQuery(isMaintainer === true && project?.githubProject === null)
  const boardItemsQuery = useGitHubProjectBoardItemsQuery(slug, isMaintainer === true && project?.githubProject !== null && project !== undefined)
  const attachMutation = useAttachGitHubProjectBoardMutation(slug)
  const detachMutation = useDetachGitHubProjectBoardMutation(slug)
  const addIssueMutation = useAddIssueToGitHubProjectMutation(slug)
  const updateStatusMutation = useUpdateGitHubProjectStatusMutation(slug)
  const [selectedBoardId, setSelectedBoardId] = useState('')
  const [showEdit, setShowEdit] = useState(false)
  const [feedback, setFeedback] = useState('')

  const boards = boardsQuery.data?.boards ?? []
  const issues = flattenPages(issuesQuery.data, (page) => page.issues)
  const issueTotal = issuesQuery.data?.pages[0]?.page?.total ?? issues.length
  const issueLabels = issuesQuery.data?.pages[0]?.facets?.labels ?? []
  const hasIssueFilter = debouncedIssueQuery.trim().length > 0 || issueLabel !== 'all'
  const board = boardItemsQuery.data?.board
  const boardIssueKeys = useMemo(() => new Set((board?.items ?? []).map((item) => `${item.repository ?? ''}#${item.number ?? ''}`)), [board])

  async function connectBoard() {
    if (!selectedBoardId) return
    setFeedback('')
    try {
      await attachMutation.mutateAsync(selectedBoardId)
      setFeedback('GitHub Project connected.')
    } catch (cause) {
      setFeedback(readableError(cause))
    }
  }

  async function disconnectBoard() {
    setFeedback('')
    try {
      await detachMutation.mutateAsync()
      setFeedback('GitHub Project disconnected. The board and its items were not changed on GitHub.')
    } catch (cause) {
      setFeedback(readableError(cause))
    }
  }

  async function addIssue(issueNodeId: string) {
    setFeedback('')
    try {
      await addIssueMutation.mutateAsync(issueNodeId)
      setFeedback('Issue added to the GitHub Project.')
    } catch (cause) {
      setFeedback(readableError(cause))
    }
  }

  async function updateStatus(itemId: string, optionId: string) {
    try {
      await updateStatusMutation.mutateAsync({ itemId, optionId })
      setFeedback('Project status updated on GitHub.')
    } catch (cause) {
      setFeedback(readableError(cause))
    }
  }

  if (isPending) return <AppLayout section="Project details"><ProjectDetailSkeleton /></AppLayout>
  if (isError || !project) {
    return (
      <AppLayout section="Project details">
        <div className="project-error project-error-block" role="alert"><div><h2>Project could not be loaded.</h2><p>{readableError(error)}</p></div><Button type="button" onClick={() => void refetch()}>Try again</Button><Link to="/projects/mine">Back to my projects</Link></div>
      </AppLayout>
    )
  }

  return (
    <AppLayout section="Project details">
      <div className="project-detail-page">
        <Link to="/projects/mine" className="project-back-link">← My projects</Link>
        <header className="project-detail-hero">
          <div className="project-detail-avatar" aria-hidden="true">{project.name.slice(0, 1).toUpperCase()}</div>
          <div className="project-detail-heading">
            <p className="overline">{project.category.replace('-', ' ').toUpperCase()} · OPEN SOURCE PROJECT</p>
            <h1>{project.name}</h1>
            <p className="project-detail-tagline">{project.tagline}</p>
            <div className="project-detail-meta">
              <a href={project.repoUrl} target="_blank" rel="noreferrer">{project.repoFullName} ↗</a>
              <span>Maintained by <a href={`https://github.com/${project.ownerLogin}`} target="_blank" rel="noreferrer">@{project.ownerLogin}</a></span>
              {project.primaryLanguage && <span>{project.primaryLanguage}</span>}
            </div>
          </div>
          <div className="project-detail-actions">
            {project.websiteUrl && <a className="kindred-button kindred-button-secondary" href={project.websiteUrl} target="_blank" rel="noreferrer">Visit website ↗</a>}
            {isMaintainer && <Button className="kindred-button kindred-button-primary" type="button" onClick={() => setShowEdit((value) => !value)}>{showEdit ? 'Close editor' : 'Edit listing'}</Button>}
            {isMaintainer && <Link className="kindred-button kindred-button-secondary" to={`/projects/${project.slug}/members`}>Members</Link>}
          </div>
        </header>

        <div className="project-detail-stats">
          <div><span>GitHub stars</span><strong>{project.stars.toLocaleString()}</strong></div>
          <div><span>Forks</span><strong>{project.forks.toLocaleString()}</strong></div>
          <div><span>Open issues</span><strong>{project.openIssues.toLocaleString()}</strong></div>
          <div><span>License</span><strong>{project.licenseSpdx ?? 'Not specified'}</strong></div>
          <div><span>Primary language</span><strong>{project.primaryLanguage ?? 'Not detected'}</strong></div>
        </div>

        <MembershipPanel project={project} />

        {showEdit && <ProjectEditForm project={project} onClose={() => setShowEdit(false)} />}

        <div className="project-detail-grid">
          <div className="project-detail-main">
            <section className="project-manage-card">
              <div className="project-card-section-heading"><div><p className="overline">ABOUT THE PROJECT</p><h2>What we are building</h2></div></div>
              <p className="project-about-copy">{project.description}</p>
              {project.topics.length > 0 && <div className="project-chip-row project-topic-row">{project.topics.map((topic) => <span className="project-chip" key={topic}>{topic}</span>)}</div>}
              {project.skills.length > 0 && <div className="project-detail-subsection"><h3>Skills and technologies</h3><div className="project-chip-row">{project.skills.map((skill) => <span className="project-chip project-chip-language" key={skill}>{skill}</span>)}</div></div>}
              {project.contributionTypes.length > 0 && <div className="project-detail-subsection"><h3>Welcome contributions in</h3><div className="project-chip-row">{project.contributionTypes.map((type) => <span className="project-chip" key={type}>{type.replace('-', ' ')}</span>)}</div></div>}
              {project.contributionGuidelines && <div className="project-detail-subsection"><h3>Contribution guidelines</h3><p className="project-about-copy">{project.contributionGuidelines}</p></div>}
              {project.communityLinks.length > 0 && (
                <div className="project-detail-subsection">
                  <h3>Community</h3>
                  <div className="project-chip-row">
                    {project.communityLinks.map((link) => <a className="project-chip project-community-link" key={link.url} href={link.url} target="_blank" rel="noreferrer">{link.label} ↗</a>)}
                  </div>
                </div>
              )}
            </section>

            <section className="project-manage-card">
              <div className="project-card-section-heading">
                <div>
                  <p className="overline">CONTRIBUTE</p>
                  <h2>Open contribution opportunities</h2>
                  <p>
                    {'Live from '}{project.repoFullName}
                    {issuesQuery.isSuccess ? ` · ${issueTotal} ${issueTotal === 1 ? 'issue' : 'issues'}${hasIssueFilter ? ' matching' : ''}` : ''}
                  </p>
                </div>
                <a href={`${project.repoUrl}/issues`} target="_blank" rel="noreferrer" className="project-text-link">All GitHub issues ↗</a>
              </div>

              <div className="project-issue-filters">
                <label className="project-search-field">
                  <span className="sr-only">Search open issues</span>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
                  <Input
                    value={issueQuery}
                    onValueChange={setIssueQuery}
                    placeholder="Search issues by title, label or #number"
                  />
                </label>
                {issueLabels.length > 0 && (
                  <div className="project-filter-field">
                    <Select
                      items={[
                        { value: 'all', label: 'All labels' },
                        ...issueLabels.map((item) => ({ value: item.name, label: `${item.name} (${item.count})` })),
                      ]}
                      value={issueLabel}
                      onValueChange={(next) => setIssueLabel(typeof next === 'string' ? next : 'all')}
                    >
                      <SelectTrigger className="project-input project-select" aria-label="Filter issues by label">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent />
                    </Select>
                  </div>
                )}
              </div>

              {issuesQuery.isPending && <div className="project-loading">Loading open issues…</div>}
              {issuesQuery.isError && <div className="project-inline-error" role="alert">{readableError(issuesQuery.error)}</div>}
              {!issuesQuery.isPending && !issuesQuery.isError && issues.length === 0 && (
                <p className="project-muted-copy">
                  {hasIssueFilter
                    ? 'No open issues match that search right now.'
                    : 'No open issues were found in this repository right now.'}
                </p>
              )}
              <div className="project-issue-list">
                {issues.map((issue) => {
                  const isInBoard = boardIssueKeys.has(`${project.repoFullName}#${issue.number}`)
                  return (
                    <article className="project-issue-row" key={issue.id}>
                      <div className="project-issue-icon" aria-hidden="true">#</div>
                      <div className="project-issue-copy">
                        <a href={issue.url} target="_blank" rel="noreferrer">{issue.title}</a>
                        <span>#{issue.number} · Updated {new Date(issue.updatedAt).toLocaleDateString()} · {issue.comments} {issue.comments === 1 ? 'comment' : 'comments'}</span>
                        <div className="project-chip-row">{issue.labels.slice(0, 3).map((label) => <span className="project-chip" key={label}>{label}</span>)}</div>
                      </div>
                      {isMaintainer && project.githubProject && (
                        isInBoard
                          ? <span className="project-in-board">In board</span>
                          : <Button type="button" className="project-small-button" disabled={addIssueMutation.isPending} onClick={() => void addIssue(issue.id)}>Add to board +</Button>
                      )}
                    </article>
                  )
                })}
              </div>

              {issuesQuery.hasNextPage && (
                <div className="project-load-more">
                  <Button
                    type="button"
                    className="kindred-button kindred-button-secondary"
                    disabled={issuesQuery.isFetchingNextPage}
                    onClick={() => void issuesQuery.fetchNextPage()}
                  >
                    {issuesQuery.isFetchingNextPage ? 'Loading…' : `Load more (${issues.length} of ${issueTotal})`}
                  </Button>
                </div>
              )}
            </section>
          </div>

          <aside className="project-detail-aside">
            <section className="project-manage-card project-github-card">
              <div className="project-card-section-heading"><div><p className="overline">PROJECT MANAGEMENT</p><h2>GitHub Projects</h2></div><span className="github-project-mark" aria-hidden="true">GH</span></div>
              {project.githubProject && isMaintainer ? (
                <>
                  <div className="linked-board-summary"><span className="linked-board-dot" /><div><strong>{project.githubProject.title}</strong><a href={project.githubProject.url} target="_blank" rel="noreferrer">Open on GitHub ↗</a></div></div>
                  {boardItemsQuery.isPending && <div className="project-loading">Loading board items…</div>}
                  {boardItemsQuery.isError && (
                    <div className="project-inline-error" role="alert">
                      <p>{readableError(boardItemsQuery.error)}</p>
                      {needsGitHubProjectPermissions(boardItemsQuery.error)
                        ? <a href={`/auth/connect-projects?next=${encodeURIComponent(`/projects/${project.slug}`)}`}>Reconnect GitHub permissions</a>
                        : <Button type="button" className="project-text-link" onClick={() => void boardItemsQuery.refetch()}>Try again</Button>}
                    </div>
                  )}
                  {board && (
                    <>
                      <div className="project-board-counts"><div><strong>{board.items.length}</strong><span>Items</span></div><div><strong>{board.items.filter((item) => item.status?.toLowerCase() === 'done').length}</strong><span>Done</span></div></div>
                      <div className="project-board-items">
                        {board.items.slice(0, 12).map((item) => (
                          <div className="project-board-item" key={item.id}>
                            <div className="project-board-item-copy"><strong>{item.title}</strong><span>{item.repository ?? item.contentType}{item.number ? ` #${item.number}` : ''}</span></div>
                            {isMaintainer && board.statusField ? (
                              <Select
                                aria-label={`Status for ${item.title}`}
                                items={[
                                  { value: 'none', label: item.status ?? 'Set status', disabled: true },
                                  ...board.statusField.options.map((option) => ({ value: option.id, label: option.name })),
                                ]}
                                value={board.statusField.options.find((option) => option.name === item.status)?.id ?? 'none'}
                                onValueChange={(next) => { if (typeof next === 'string' && next !== 'none') void updateStatus(item.id, next) }}
                                disabled={updateStatusMutation.isPending}
                              >
                                <SelectTrigger className="project-board-status-select"><SelectValue /></SelectTrigger>
                                <SelectContent />
                              </Select>
                            ) : <span className="project-board-status">{item.status ?? item.state ?? 'No status'}</span>}
                          </div>
                        ))}
                        {board.items.length === 0 && <p className="project-muted-copy">No items in this GitHub Project yet. Add an open issue from the opportunities list.</p>}
                      </div>
                      {isMaintainer && <Button className="project-disconnect-button" type="button" onClick={() => void disconnectBoard()} disabled={detachMutation.isPending}>{detachMutation.isPending ? 'Disconnecting…' : 'Disconnect board'}</Button>}
                    </>
                  )}
                </>
              ) : isMaintainer ? (
                <>
                  <p className="project-muted-copy">Connect a GitHub Projects V2 board to organize issues and pull requests alongside your Kindred listing.</p>
                  {boardsQuery.isError ? (
                    <div className="project-connect-permission">
                      <p>{readableError(boardsQuery.error)}</p>
                      {needsGitHubProjectPermissions(boardsQuery.error) ? (
                        <>
                          <a className="kindred-button kindred-button-primary" href={`/auth/connect-projects?next=${encodeURIComponent(`/projects/${project.slug}`)}`}>Connect GitHub permissions</a>
                          <span>GitHub asks for public_repo and read:org for repository verification, then project for board management. public_repo and project include write permissions. Kindred only reads repository data and changes linked board items after you request an action.</span>
                        </>
                      ) : (
                        <Button type="button" className="project-text-link" onClick={() => void boardsQuery.refetch()}>Try again</Button>
                      )}
                    </div>
                  ) : (
                    <>
                      <Field className="project-field">
                        <FieldLabel>Choose a GitHub Project</FieldLabel>
                        <Select
                          items={[
                            { value: 'none', label: boardsQuery.isPending ? 'Loading your boards…' : boards.length === 0 ? 'No open projects you can manage' : 'Select a project', disabled: true },
                            ...boards.map((item) => ({ value: item.id, label: `${item.title} · ${item.ownerLogin}` })),
                          ]}
                          value={selectedBoardId || 'none'}
                          onValueChange={(next) => setSelectedBoardId(typeof next === 'string' && next !== 'none' ? next : '')}
                          disabled={boardsQuery.isPending || boards.length === 0}
                        >
                          <SelectTrigger className="project-input project-select"><SelectValue /></SelectTrigger>
                          <SelectContent />
                        </Select>
                      </Field>
                      {boards.length === 0 && !boardsQuery.isPending && <p className="project-field-help">No open GitHub Projects V2 boards with write access were found. Create a board or ask its owner to grant you permission, then refresh this page.</p>}
                      <Button type="button" className="kindred-button kindred-button-primary project-connect-button" onClick={() => void connectBoard()} disabled={!selectedBoardId || attachMutation.isPending}>{attachMutation.isPending ? 'Connecting…' : 'Connect selected board'}</Button>
                    </>
                  )}
                </>
              ) : (
                <p className="project-muted-copy">Browse the repository issues and contribution opportunities above. Project planning takes place on GitHub.</p>
              )}
            </section>
            <section className="project-manage-card project-maintainer-card">
              <p className="overline">PROJECT MAINTAINER</p>
              <div className="project-maintainer-identity"><div className="project-maintainer-avatar">{project.ownerLogin.slice(0, 1).toUpperCase()}</div><div><strong>{project.ownerLogin}</strong><a href={`https://github.com/${project.ownerLogin}`} target="_blank" rel="noreferrer">GitHub profile ↗</a></div></div>
              <p>Project repository verified through GitHub.{formatCreated(project.createdAt)}</p>
            </section>
          </aside>
        </div>
        {feedback && <div className="project-feedback" role="status">{feedback}</div>}
      </div>
    </AppLayout>
  )
}
