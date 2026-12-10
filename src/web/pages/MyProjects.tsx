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
import { AppLayout } from '../components/AppLayout'
import { useMyProjectsQuery } from '../api/projects'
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

function ProjectCard({ project }: { project: KindredProject }) {
  const skills = project.skills.filter((skill) => skill !== project.primaryLanguage)
  return (
    <article className="project-card">
      <div className="project-card-topline">
        <span className="project-category">{CATEGORY_LABELS[project.category] ?? 'Open source'}</span>
        <span className="project-role">{project.maintainerRole === 'owner' ? 'Owner' : 'Maintainer'}</span>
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
        <Link to={`/projects/${project.slug}`} className="project-card-action">Manage project <span aria-hidden="true">→</span></Link>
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
      <h2>You have not registered a project yet.</h2>
      <p>Register an open-source repository to create its public Kindred page and start attracting contributors.</p>
      <Link to="/projects/new" className="kindred-button kindred-button-primary">Register your project <span aria-hidden="true">→</span></Link>
    </div>
  )
}

export function MyProjects() {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')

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
          <p className="overline">MAINTAINER WORKSPACE</p>
          <h1>Your projects.</h1>
          <p>Manage the open-source projects you have registered on Kindred.</p>
        </div>
        <Link to="/projects/new" className="kindred-button kindred-button-primary"><span aria-hidden="true">＋</span> Register a project</Link>
      </section>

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
          : <div className="project-grid">{projects.map((project) => <ProjectCard key={project.id} project={project} />)}</div>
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
    </AppLayout>
  )
}
