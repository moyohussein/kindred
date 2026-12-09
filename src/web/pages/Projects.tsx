import { useMemo, useState } from 'react'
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
import { useMyProjectsQuery, useProjectDirectoryQuery } from '../api/projects'
import type { KindredProject } from '../../shared/types'
import { useAuth } from '../hooks/useAuth'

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

function ProjectCard({ project, mine = false }: { project: KindredProject; mine?: boolean }) {
  const skills = project.skills.filter((skill) => skill !== project.primaryLanguage)
  return (
    <article className="project-card">
      <div className="project-card-topline">
        <span className="project-category">{CATEGORY_LABELS[project.category] ?? 'Open source'}</span>
        {mine && <span className="project-role">{project.maintainerRole === 'owner' ? 'Owner' : 'Maintainer'}</span>}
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
        <Link to={`/projects/${project.slug}`} className="project-card-action">{mine ? 'Manage project' : 'View project'} <span aria-hidden="true">→</span></Link>
      </div>
    </article>
  )
}

function ProjectGrid({ projects, mine }: { projects: KindredProject[]; mine: boolean }) {
  if (projects.length === 0) {
    return (
      <div className="project-empty">
        <div className="project-empty-mark" aria-hidden="true">⌘</div>
        <h2>{mine ? 'You have not registered a project yet.' : 'No projects match those filters.'}</h2>
        <p>{mine ? 'Register an open-source repository to create its public Kindred page and start attracting contributors.' : 'Try another search or clear a filter to see more projects.'}</p>
        {mine && <Link to="/projects/new" className="kindred-button kindred-button-primary">Register your project <span aria-hidden="true">→</span></Link>}
      </div>
    )
  }
  return <div className="project-grid">{projects.map((project) => <ProjectCard key={project.id} project={project} mine={mine} />)}</div>
}

export function ProjectDirectory() {
  const { user } = useAuth()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [language, setLanguage] = useState('')
  const { data, isPending, isError, error, refetch } = useProjectDirectoryQuery({ q: search, category, language })
  const projects = data?.projects ?? []
  const languages = useMemo(() => [...new Set(projects.map((project) => project.primaryLanguage).filter((item): item is string => item !== null))].sort(), [projects])

  return (
    <AppLayout section="Explore projects">
      <section className="projects-hero">
        <div className="projects-hero-copy">
          <p className="overline">THE KINDRED DIRECTORY</p>
          <h1>Find a project<br /><span>worth building with.</span></h1>
          <p>Explore open-source projects looking for thoughtful contributors. Find work that fits your skills, interests and curiosity.</p>
          <div className="projects-hero-actions">
            <Button
              className="kindred-button kindred-button-primary"
              type="button"
              onClick={() => document.getElementById('project-directory')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            >
              Explore projects <span aria-hidden="true">↓</span>
            </Button>
            {user
              ? <Link to="/projects/new" className="kindred-button kindred-button-secondary">Register a project</Link>
              : <a href="/auth/login?next=%2Fprojects%2Fnew" className="kindred-button kindred-button-secondary">Register a project</a>}
          </div>
        </div>
        <div className="projects-hero-aside" aria-hidden="true">
          <div className="projects-hero-orbit orbit-one" />
          <div className="projects-hero-orbit orbit-two" />
          <div className="projects-hero-center"><span>k.</span></div>
          <span className="orbit-label orbit-label-top">OPEN SOURCE</span>
          <span className="orbit-label orbit-label-bottom">BUILT TOGETHER</span>
        </div>
      </section>

      <section id="project-directory" className="project-directory-section">
        <div className="project-section-heading">
          <div>
            <p className="overline">EXPLORE</p>
            <h2>Projects with room for you.</h2>
            <p>Browse registered projects and find your next contribution.</p>
          </div>
          {user
            ? <Link to="/projects/mine" className="project-text-link">Manage your projects <span aria-hidden="true">→</span></Link>
            : <a href="/auth/login?next=%2Fprojects%2Fmine" className="project-text-link">Manage your projects <span aria-hidden="true">→</span></a>}
        </div>
        <div className="project-filters">
          <label className="project-search-field">
            <span className="sr-only">Search projects</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></svg>
            <Input value={search} onValueChange={setSearch} placeholder="Search projects, tools or topics" />
          </label>
          <div className="project-filter-field">
            <Select
              items={[{ value: 'all', label: 'All categories' }, ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))]}
              value={category || 'all'}
              onValueChange={(next) => setCategory(typeof next === 'string' && next !== 'all' ? next : '')}
            >
              <SelectTrigger className="project-input project-select" aria-label="Filter by category"><SelectValue /></SelectTrigger>
              <SelectContent />
            </Select>
          </div>
          <div className="project-filter-field">
            <Select
              items={[
                { value: 'all', label: 'All languages' },
                ...languages.map((item) => ({ value: item, label: item })),
              ]}
              value={language || 'all'}
              onValueChange={(next) => setLanguage(typeof next === 'string' && next !== 'all' ? next : '')}
              disabled={languages.length === 0}
            >
              <SelectTrigger className="project-input project-select" aria-label="Filter by language"><SelectValue /></SelectTrigger>
              <SelectContent />
            </Select>
          </div>
        </div>
        <div className="project-results-line">
          <span>{isPending ? 'Loading projects…' : `${data?.total ?? 0} ${data?.total === 1 ? 'project' : 'projects'}`}</span>
          <span>Public projects registered on Kindred</span>
        </div>
        {isPending ? <div className="project-loading" role="status">Loading the directory…</div> : null}
        {isError ? <div className="project-error" role="alert"><span>{error instanceof Error ? error.message : 'Projects could not be loaded.'}</span><Button type="button" onClick={() => void refetch()}>Try again</Button></div> : null}
        {!isPending && !isError && <ProjectGrid projects={projects} mine={false} />}
      </section>
    </AppLayout>
  )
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
      <div className="project-results-line"><span>{isPending ? 'Loading…' : `${data?.total ?? 0} registered`}</span><Link to="/projects" className="project-text-link">Explore the directory →</Link></div>
      {isPending ? <div className="project-loading" role="status">Loading your projects…</div> : null}
      {isError ? <div className="project-error" role="alert"><span>{error instanceof Error ? error.message : 'Your projects could not be loaded.'}</span><Button type="button" onClick={() => void refetch()}>Try again</Button></div> : null}
      {!isPending && !isError && <ProjectGrid projects={projects} mine />}
    </AppLayout>
  )
}
