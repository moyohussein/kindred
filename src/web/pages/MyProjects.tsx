import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@ui-sdk/react/button'
import { Input } from '@ui-sdk/react/input'
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { AppLayout } from '../components/AppLayout'
import { useMyProjectsQuery } from '../api/projects'
import {
  useFollowingProjectsQuery,
  useJoinedProjectsQuery,
  useUnfollowProjectMutation,
} from '../api/membership'
import { flattenPages } from '../api/queries'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import type { KindredProject } from '../../shared/types'

const CATEGORY_LABELS: Record<string, string> = {
  'developer-tools': 'Developer tools',
  web: 'Web',
  mobile: 'Mobile',
  'ai-data': 'AI & data',
  infrastructure: 'Infrastructure',
  education: 'Education',
  community: 'Community',
  other: 'Other',
}

const CATEGORY_OPTIONS = [
  { value: 'all', label: 'All categories' },
  ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label })),
]

export function ProjectCardShell({ project, topline, footer }: {
  project: KindredProject
  topline: string
  footer: React.ReactNode
}) {
  const skills = project.skills.filter((skill) => skill !== project.primaryLanguage)
  return (
    <article className="project-card">
      <div className="project-card-topline">
        <span className="project-category">{CATEGORY_LABELS[project.category] ?? 'Open source'}</span>
        <span className="project-role">{topline}</span>
      </div>
      <div className="project-card-heading">
        <div className="project-avatar" aria-hidden="true">{project.name.slice(0, 1).toUpperCase()}</div>
        <div className="project-card-title-wrap">
          <h2><Link to={`/projects/${project.slug}`}>{project.name}</Link></h2>
          <a href={project.repoUrl} target="_blank" rel="noreferrer" className="project-repo-link">{project.repoFullName} <span aria-hidden="true">↗</span></a>
        </div>
      </div>
      <p className="project-tagline">{project.tagline}</p>
      <p className="project-description">{project.description}</p>
      <div className="project-chip-row">
        {project.primaryLanguage && <span className="project-chip project-chip-language">{project.primaryLanguage}</span>}
        {skills.slice(0, 3).map((skill) => <span className="project-chip" key={skill}>{skill}</span>)}
        {skills.length > 3 && <span className="project-chip">+{skills.length - 3}</span>}
      </div>
      <div className="project-card-footer">
        <div className="project-stats">
          <span><span aria-hidden="true">★</span> {project.stars.toLocaleString()}</span>
          <span><span aria-hidden="true">⑂</span> {project.forks.toLocaleString()}</span>
          <span><span aria-hidden="true">◉</span> {project.openIssues.toLocaleString()} open issues</span>
        </div>
        {footer}
      </div>
    </article>
  )
}

function EmptyProjects({ filtered, onClear }: { filtered: boolean; onClear: () => void }) {
  if (filtered) {
    return (
      <div className="project-empty">
        <div className="project-empty-mark" aria-hidden="true">⌕</div>
        <h2>No projects match that search.</h2>
        <p>Try a shorter search term or pick another category.</p>
        <Button type="button" className="kindred-button kindred-button-secondary" onClick={onClear}>
          Clear filters
        </Button>
      </div>
    )
  }

  return (
    <div className="project-empty">
      <div className="project-empty-mark" aria-hidden="true">⌘</div>
      <h2>You're not managing any projects yet.</h2>
      <p>Register an open-source repository to create its public Kindred page and start attracting contributors.</p>
      <Link to="/projects/new" className="kindred-button kindred-button-primary">Register a project <span aria-hidden="true">→</span></Link>
    </div>
  )
}

function JoinedEmpty() {
  return (
    <div className="project-empty">
      <div className="project-empty-mark" aria-hidden="true">◇</div>
      <h2>You haven't joined any projects yet.</h2>
      <p>Explore open-source projects and find something worth building.</p>
      <Link to="/projects/directory" className="kindred-button kindred-button-primary">Explore projects <span aria-hidden="true">→</span></Link>
    </div>
  )
}

function FollowingEmpty() {
  return (
    <div className="project-empty">
      <div className="project-empty-mark" aria-hidden="true">◇</div>
      <h2>Projects you're interested in will appear here.</h2>
      <p>Follow a project to keep it close without joining yet.</p>
      <Link to="/projects/directory" className="kindred-button kindred-button-primary">Explore projects <span aria-hidden="true">→</span></Link>
    </div>
  )
}

function ListState({ query, children }: {
  query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => void }
  children: React.ReactNode
}) {
  if (query.isPending) return <div className="project-loading" role="status">Loading…</div>
  if (query.isError) {
    return (
      <div className="project-error" role="alert">
        <span>{query.error instanceof Error ? query.error.message : 'This list could not be loaded.'}</span>
        <Button type="button" onClick={query.refetch}>Try again</Button>
      </div>
    )
  }
  return <>{children}</>
}

function JoinedTab() {
  const joinedQuery = useJoinedProjectsQuery()
  const rows = flattenPages(joinedQuery.data, (page) => page.projects)
  return (
    <ListState query={joinedQuery}>
      {rows.length === 0 ? <JoinedEmpty /> : (
        <div className="project-grid">
          {rows.map((row) => (
            <ProjectCardShell
              key={row.membershipId}
              project={row.project}
              topline={`Member since ${new Date(row.joinedAt).toLocaleDateString()}`}
              footer={<Link to={`/projects/${row.project.slug}/workspace`} className="project-card-action">Open workspace <span aria-hidden="true">→</span></Link>}
            />
          ))}
        </div>
      )}
    </ListState>
  )
}

function FollowingTab() {
  const followingQuery = useFollowingProjectsQuery()
  const unfollowMutation = useUnfollowProjectMutation()
  const rows = flattenPages(followingQuery.data, (page) => page.projects)
  return (
    <ListState query={followingQuery}>
      {rows.length === 0 ? <FollowingEmpty /> : (
        <div className="project-grid">
          {rows.map((row) => (
            <ProjectCardShell
              key={row.project.id}
              project={row.project}
              topline={`Following since ${new Date(row.followedAt).toLocaleDateString()}`}
              footer={
                <div className="project-card-footer-actions">
                  <Link to={`/projects/${row.project.slug}`} className="project-card-action">Open project <span aria-hidden="true">→</span></Link>
                  <Button
                    type="button"
                    className="project-text-link"
                    disabled={unfollowMutation.isPending}
                    onClick={() => void unfollowMutation.mutateAsync(row.project.id)}
                  >
                    Unfollow
                  </Button>
                </div>
              }
            />
          ))}
        </div>
      )}
    </ListState>
  )
}

export function MyProjects() {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [tab, setTab] = useState('managed')

  // The worker owns search and filtering, so both apply to every project the
  // maintainer has, not just the rows on this page.
  const debouncedQuery = useDebouncedValue(query, 300)
  const projectsQuery = useMyProjectsQuery({ q: debouncedQuery, category })
  const projects = flattenPages(projectsQuery.data, (page) => page.projects)
  const firstPage = projectsQuery.data?.pages[0]
  const total = firstPage?.total ?? projects.length
  const hasFilter = debouncedQuery.trim().length > 0 || category !== 'all'

  function clearFilters() {
    setQuery('')
    setCategory('all')
  }

  return (
    <AppLayout section="My projects">
      <section className="my-projects-heading">
        <div>
          <p className="overline">PROJECT WORKSPACE</p>
          <h1>Your projects.</h1>
          <p>Projects you manage, have joined, and follow — all in one place.</p>
        </div>
        <Link to="/projects/new" className="kindred-button kindred-button-primary"><span aria-hidden="true">＋</span> Register a project</Link>
      </section>

      <Tabs value={tab} onValueChange={(next) => { if (typeof next === 'string') setTab(next) }}>
        <TabsList aria-label="Project relationship" className="project-tabs-list">
          <TabsTab value="joined">Joined</TabsTab>
          <TabsTab value="managed">Managed</TabsTab>
          <TabsTab value="following">Following</TabsTab>
        </TabsList>

        <TabsPanel value="joined"><JoinedTab /></TabsPanel>

        <TabsPanel value="managed">
          <div className="project-filters">
            <label className="project-search-field">
              <span className="sr-only">Search your projects</span>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
              <Input
                value={query}
                onValueChange={setQuery}
                placeholder="Search by name, repo or description"
              />
            </label>
            <div className="project-filter-field">
              <Select
                items={CATEGORY_OPTIONS}
                value={category}
                onValueChange={(next) => setCategory(typeof next === 'string' ? next : 'all')}
              >
                <SelectTrigger className="project-input project-select" aria-label="Filter by category"><SelectValue /></SelectTrigger>
                <SelectContent />
              </Select>
            </div>
          </div>

          <div className="project-results-line">
            <span>
              {projectsQuery.isPending
                ? 'Loading…'
                : hasFilter
                  ? `${total} ${total === 1 ? 'match' : 'matches'}`
                  : `${total} registered`}
            </span>
            {hasFilter
              ? <Button type="button" className="project-text-link" onClick={clearFilters}>Clear filters</Button>
              : <Button type="button" className="project-text-link" onClick={() => void projectsQuery.refetch()}>Refresh</Button>}
          </div>

          {projectsQuery.isPending ? <div className="project-loading" role="status">Loading your projects…</div> : null}
          {projectsQuery.isError ? (
            <div className="project-error" role="alert">
              <span>{projectsQuery.error instanceof Error ? projectsQuery.error.message : 'Your projects could not be loaded.'}</span>
              <Button type="button" onClick={() => void projectsQuery.refetch()}>Try again</Button>
            </div>
          ) : null}

          {!projectsQuery.isPending && !projectsQuery.isError && (
            projects.length === 0
              ? <EmptyProjects filtered={hasFilter} onClear={clearFilters} />
              : <div className="project-grid">{projects.map((project) => <ManagedCard key={project.id} project={project} />)}</div>
          )}

          {projectsQuery.hasNextPage && (
            <div className="project-load-more">
              <Button
                type="button"
                className="kindred-button kindred-button-secondary"
                disabled={projectsQuery.isFetchingNextPage}
                onClick={() => void projectsQuery.fetchNextPage()}
              >
                {projectsQuery.isFetchingNextPage ? 'Loading…' : `Load more (${projects.length} of ${total})`}
              </Button>
            </div>
          )}
        </TabsPanel>

        <TabsPanel value="following"><FollowingTab /></TabsPanel>
      </Tabs>
    </AppLayout>
  )
}

function ManagedCard({ project }: { project: KindredProject }) {
  return (
    <ProjectCardShell
      project={project}
      topline={project.maintainerRole === 'owner' ? 'Owner' : 'Maintainer'}
      footer={
        <div className="project-card-footer-actions">
          <Link to={`/projects/${project.slug}`} className="project-card-action">Manage project <span aria-hidden="true">→</span></Link>
          <Link to={`/projects/${project.slug}/members`} className="project-card-action">Members</Link>
        </div>
      }
    />
  )
}
