import { Link } from 'react-router-dom'
import { Button } from '@ui-sdk/react/button'
import { AppLayout } from '../components/AppLayout'
import { useMyProjectsQuery } from '../api/projects'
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

function ProjectGrid({ projects }: { projects: KindredProject[] }) {
  if (projects.length === 0) {
    return (
      <div className="project-empty">
        <div className="project-empty-mark" aria-hidden="true">⌘</div>
        <h2>You have not registered a project yet.</h2>
        <p>Register an open-source repository to create its public Kindred page and start attracting contributors.</p>
        <Link to="/projects/new" className="kindred-button kindred-button-primary">Register your project <span aria-hidden="true">→</span></Link>
      </div>
    )
  }
  return <div className="project-grid">{projects.map((project) => <ProjectCard key={project.id} project={project} />)}</div>
}

export function MyProjects() {
  const { data, isPending, isError, error, refetch } = useMyProjectsQuery()
  const projects = data?.projects ?? []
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
      <div className="project-results-line">
        <span>{isPending ? 'Loading…' : `${data?.total ?? 0} registered`}</span>
        <Button type="button" className="project-text-link" onClick={() => void refetch()}>Refresh</Button>
      </div>
      {isPending ? <div className="project-loading" role="status">Loading your projects…</div> : null}
      {isError ? <div className="project-error" role="alert"><span>{error instanceof Error ? error.message : 'Your projects could not be loaded.'}</span><Button type="button" onClick={() => void refetch()}>Try again</Button></div> : null}
      {!isPending && !isError && <ProjectGrid projects={projects} />}
    </AppLayout>
  )
}
