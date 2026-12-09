import { Link, useSearchParams } from 'react-router-dom'
import { useState } from 'react'
import { Button } from '@ui-sdk/react/button'
import { SiteFooter } from '../components/SiteFooter'
import { useProjectDirectoryQuery } from '../api/projects'

export function Landing() {
  const [params] = useSearchParams()
  const [dismissed, setDismissed] = useState(false)
  const hasError = params.get('error') === 'auth_failed'
  // Public directory count, used as the teaser that shows other people are here.
  const { data: directory, isSuccess: directoryLoaded } = useProjectDirectoryQuery()
  const projectCount = directory?.total ?? 0
  const featuredProjects = (directory?.projects ?? []).slice(0, 4)

  return (
    <div className="landing-page">
      {hasError && !dismissed && (
        <div role="alert" className="alert-banner fixed left-1/2 top-4 z-20 -translate-x-1/2">
          <div className="flex items-center justify-between gap-4">
            <span>GitHub sign-in failed. Please try again.</span>
            <Button type="button" onClick={() => setDismissed(true)} aria-label="Dismiss error">×</Button>
          </div>
        </div>
      )}

      <main className="landing-shell">
        <div className="landing-header-row">
          <a href="/" className="brand landing-brand" aria-label="Kindred home">
            <span className="brand-mark" aria-hidden="true">k.</span>
            <span className="brand-name">kindred<span>.</span></span>
          </a>
          <Link to="/projects" className="landing-project-link">Explore projects <span aria-hidden="true">↗</span></Link>
        </div>

        <section className="landing-copy">
          <p className="overline">OPEN SOURCE, WITH DIRECTION</p>
          <h1>Find work worth <em>showing up for.</em></h1>
          <p className="landing-description">
            Kindred helps you find open-source issues that fit your experience, then gives you a clear place to start.
          </p>

          <ul className="landing-points">
            <li className="landing-point">
              <span className="point-number">01</span>
              <span>Recommendations shaped by the languages in your public GitHub repositories.</span>
            </li>
            <li className="landing-point">
              <span className="point-number">02</span>
              <span>A simple review flow to save promising issues and skip the rest.</span>
            </li>
            <li className="landing-point">
              <span className="point-number">03</span>
              <span>Practical contribution plans for the issues you decide to keep.</span>
            </li>
          </ul>

          <Button render={<a href="/auth/login" />} className="github-cta">
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.55.1.76-.24.76-.54v-1.9c-3.1.68-3.76-1.32-3.76-1.32-.5-1.3-1.24-1.65-1.24-1.65-1.01-.69.08-.68.08-.68 1.12.08 1.7 1.15 1.7 1.15 1 1.7 2.63 1.21 3.27.92.1-.72.39-1.21.71-1.49-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.06 1.15a10.63 10.63 0 0 1 5.57 0c2.12-1.45 3.06-1.15 3.06-1.15.61 1.54.23 2.68.11 2.96.72.78 1.15 1.78 1.15 3 0 4.29-2.61 5.23-5.1 5.51.4.35.76 1.02.76 2.06v3.06c0 .3.2.65.77.54A11.1 11.1 0 0 0 12 .9Z" />
            </svg>
            Continue with GitHub
          </Button>
          <p className="landing-permission">
            Basic sign-in requests <code>read:user</code>. Project registration and GitHub Projects integrations request additional access only when you start those features. Kindred reads repository data and only changes linked board items after you request an action.
          </p>
        </section>

        <aside className="landing-art" aria-label="Example of a matched open-source issue">
          <div className="art-topline">
            <span>Example recommendation</span>
            <span className="art-status">Matched to your profile</span>
          </div>
          <article className="art-issue">
            <div className="art-repo">
              <span className="art-repo-mark">TS</span>
              <span><strong>vercel</strong> / next.js</span>
            </div>
            <h2>Clarify route handler caching examples</h2>
            <p>
              Improve the caching guide with examples that explain how request methods affect response caching.
            </p>
            <div className="art-tags">
              <span>TypeScript</span>
              <span>Documentation</span>
              <span>Good first issue</span>
            </div>
            <div className="art-bottom">
              <div className="art-score"><strong>92</strong>Strong profile fit</div>
              <span className="art-save">Save issue <span aria-hidden="true">↗</span></span>
            </div>
          </article>
          <p className="landing-note">A clearer starting point for your next open-source contribution.</p>
        </aside>
      </main>

      <section className="landing-projects" aria-label="Projects registered on Kindred">
        <div className="landing-projects-headline">
          <p className="overline">THE KINDRED DIRECTORY</p>
          <p className="landing-projects-count">
            {!directoryLoaded
              ? 'Loading registered projects…'
              : projectCount === 0
                ? 'The directory is just opening.'
                : <><strong>{projectCount.toLocaleString()}</strong> {projectCount === 1 ? 'project is' : 'projects are'} building in the open</>}
          </p>
        </div>

        {directoryLoaded && projectCount > 0 ? (
          <ul className="landing-projects-list">
            {featuredProjects.map((project) => (
              <li key={project.id}>
                <span className="landing-project-lang">{project.primaryLanguage ?? 'Open source'}</span>
                <span>{project.name}</span>
              </li>
            ))}
            {projectCount > featuredProjects.length && (
              <li className="landing-projects-more">+{projectCount - featuredProjects.length} more</li>
            )}
          </ul>
        ) : (
          <p className="landing-projects-empty">
            {directoryLoaded
              ? 'Register your repository to be one of the first projects contributors can find.'
              : 'Registered open-source projects looking for contributors.'}
          </p>
        )}

        <Link to={projectCount > 0 ? '/projects' : '/auth/login?next=%2Fprojects%2Fnew'} className="landing-project-link">
          {projectCount > 0 ? 'Explore the directory' : 'Register a project'} <span aria-hidden="true">→</span>
        </Link>
      </section>

      <SiteFooter />
    </div>
  )
}
