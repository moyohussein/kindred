import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@ui-sdk/react/button'
import { Input } from '@ui-sdk/react/input'
import { AppLayout } from '../components/AppLayout'
import { ProjectCardShell } from './MyProjects'
import { useProjectDirectoryQuery } from '../api/projects'
import { flattenPages } from '../api/queries'
import { useDebouncedValue } from '../hooks/useDebouncedValue'

/**
 * Read-only directory of published Kindred projects. Members join from each
 * project's own page; this list is the way in.
 */
export function ProjectsDirectory() {
  const [query, setQuery] = useState('')
  const debouncedQuery = useDebouncedValue(query, 300)
  const projectsQuery = useProjectDirectoryQuery({ q: debouncedQuery })
  const projects = flattenPages(projectsQuery.data, (page) => page.projects)
  const total = projectsQuery.data?.pages[0]?.total ?? projects.length

  return (
    <AppLayout section="Explore projects">
      <section className="my-projects-heading">
        <div>
          <p className="overline">PROJECT DIRECTORY</p>
          <h1>Explore projects.</h1>
          <p>Registered open-source projects looking for contributors. Follow, join, and start building.</p>
        </div>
      </section>

      <div className="project-filters">
        <label className="project-search-field">
          <span className="sr-only">Search projects</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
          <Input
            value={query}
            onValueChange={setQuery}
            placeholder="Search by name, repo or description"
          />
        </label>
      </div>

      <div className="project-results-line">
        <span>{projectsQuery.isPending ? 'Loading…' : `${total} ${total === 1 ? 'project' : 'projects'}`}</span>
      </div>

      {projectsQuery.isPending && <div className="project-loading" role="status">Loading projects…</div>}
      {projectsQuery.isError && (
        <div className="project-error" role="alert">
          <span>{projectsQuery.error instanceof Error ? projectsQuery.error.message : 'The directory could not be loaded.'}</span>
          <Button type="button" onClick={() => void projectsQuery.refetch()}>Try again</Button>
        </div>
      )}

      {!projectsQuery.isPending && !projectsQuery.isError && (
        projects.length === 0 ? (
          <div className="project-empty">
            <div className="project-empty-mark" aria-hidden="true">⌕</div>
            <h2>No projects match that search.</h2>
            <p>Try a shorter search term.</p>
          </div>
        ) : (
          <div className="project-grid">
            {projects.map((project) => (
              <ProjectCardShell
                key={project.id}
                project={project}
                topline={project.primaryLanguage ?? 'Open source'}
                footer={<Link to={`/projects/${project.slug}`} className="project-card-action">View project <span aria-hidden="true">→</span></Link>}
              />
            ))}
          </div>
        )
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
