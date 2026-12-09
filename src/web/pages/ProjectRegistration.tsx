import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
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
import {
  useCreateProjectMutation,
  useVerifyProjectRepositoryMutation,
  type CreateProjectInput,
} from '../api/projects'
import type { ProjectRepositoryVerification } from '../../shared/types'
import { ApiError } from '../api/client'

const CATEGORIES: Array<[string, string]> = [
  ['developer-tools', 'Developer tools'],
  ['web', 'Web applications'],
  ['mobile', 'Mobile'],
  ['ai-data', 'AI & data'],
  ['infrastructure', 'Infrastructure'],
  ['education', 'Education'],
  ['community', 'Community'],
  ['other', 'Other'],
]
const CONTRIBUTION_TYPES: Array<[string, string]> = [
  ['features', 'Features'],
  ['bug-fixes', 'Bug fixes'],
  ['documentation', 'Documentation'],
  ['testing', 'Testing'],
  ['design', 'Design'],
  ['accessibility', 'Accessibility'],
  ['translations', 'Translations'],
]

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

export function ProjectRegistration() {
  const navigate = useNavigate()
  const verifyMutation = useVerifyProjectRepositoryMutation()
  const createMutation = useCreateProjectMutation()
  const [repository, setRepository] = useState('')
  const [verifiedRepo, setVerifiedRepo] = useState<ProjectRepositoryVerification | null>(null)
  const [name, setName] = useState('')
  const [tagline, setTagline] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('developer-tools')
  const [websiteUrl, setWebsiteUrl] = useState('')
  const [skillsText, setSkillsText] = useState('')
  const [contributionTypes, setContributionTypes] = useState<string[]>(['features', 'bug-fixes'])
  const [formError, setFormError] = useState('')
  const [needsGitHubAccess, setNeedsGitHubAccess] = useState(false)

  async function verifyRepository(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError('')
    setNeedsGitHubAccess(false)
    setVerifiedRepo(null)
    try {
      const result = await verifyMutation.mutateAsync(repository.trim())
      if (result.existingSlug) {
        navigate(`/projects/${result.existingSlug}`)
        return
      }
      setVerifiedRepo(result.repository)
      setName(result.repository.name)
      setDescription(result.repository.description ?? '')
      setSkillsText(result.repository.topics.slice(0, 8).join(', '))
    } catch (error) {
      setFormError(errorMessage(error))
      setNeedsGitHubAccess(error instanceof ApiError && error.status === 403 && error.message.includes('additional GitHub permissions'))
    }
  }

  function toggleContributionType(value: string) {
    setContributionTypes((current) => current.includes(value)
      ? current.filter((item) => item !== value)
      : [...current, value])
  }

  async function publishProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!verifiedRepo) return
    setFormError('')
    setNeedsGitHubAccess(false)
    const payload: CreateProjectInput = {
      repository: verifiedRepo.fullName,
      name: name.trim(),
      tagline: tagline.trim(),
      description: description.trim(),
      category,
      websiteUrl: websiteUrl.trim(),
      skills: [...new Set(skillsText.split(',').map((item) => item.trim()).filter(Boolean))].slice(0, 12),
      contributionTypes,
    }
    try {
      const result = await createMutation.mutateAsync(payload)
      navigate(`/projects/${result.project.slug}`)
    } catch (error) {
      setFormError(errorMessage(error))
      setNeedsGitHubAccess(error instanceof ApiError && error.status === 403 && error.message.includes('additional GitHub permissions'))
    }
  }

  return (
    <AppLayout section="Register project">
      <div className="project-form-page">
        <Link to="/projects/mine" className="project-back-link">← Back to my projects</Link>
        <header className="project-form-heading">
          <p className="overline">FOR PROJECT MAINTAINERS</p>
          <h1>Bring your project<br /><span>to Kindred.</span></h1>
          <p>Tell developers what you are building and where you need help. Your listing will appear in the public project directory.</p>
        </header>

        <section className="project-form-panel">
          <div className="project-form-step-head">
            <span className={`project-step-number${verifiedRepo ? ' is-complete' : ''}`}>01</span>
            <div>
              <h2>Connect a repository</h2>
              <p>Kindred checks that you have maintainer access. Only public repositories are listed.</p>
            </div>
          </div>
          {!verifiedRepo ? (
            <form className="project-verify-form" onSubmit={(event) => void verifyRepository(event)}>
              <label className="project-field-label" htmlFor="project-repository">GitHub repository URL</label>
              <div className="project-verify-row">
                <Input
                  id="project-repository"
                  className="project-input"
                  value={repository}
                  onValueChange={setRepository}
                  placeholder="https://github.com/owner/repository"
                  required
                  autoComplete="url"
                />
                <Button className="kindred-button kindred-button-primary" type="submit" disabled={verifyMutation.isPending || repository.trim().length < 3}>
                  {verifyMutation.isPending ? 'Checking…' : 'Verify repository'}
                </Button>
              </div>
              <p className="project-field-help">You need write, maintain or admin access on a public GitHub repository. Kindred reads repository metadata and issues. It does not edit source files.</p>
            </form>
          ) : (
            <div className="project-verified-repo">
              <span className="project-verified-check" aria-hidden="true">✓</span>
              <div className="project-verified-copy">
                <strong>{verifiedRepo.fullName}</strong>
                <span>{verifiedRepo.language ?? 'Language not detected'} · {verifiedRepo.stars.toLocaleString()} stars · {verifiedRepo.permission.toLowerCase()} access</span>
              </div>
              <Button type="button" className="project-text-link" onClick={() => setVerifiedRepo(null)}>Change</Button>
            </div>
          )}

          {verifiedRepo && (
            <>
              <div className="project-form-divider" />
              <div className="project-form-step-head">
                <span className="project-step-number">02</span>
                <div>
                  <h2>Tell the community about it</h2>
                  <p>Use clear language. Help contributors understand the project and how they can help.</p>
                </div>
              </div>
              <form className="project-registration-form" onSubmit={(event) => void publishProject(event)}>
                <div className="project-form-grid">
                  <Field className="project-field">
                    <FieldLabel>Project name</FieldLabel>
                    <Input className="project-input" value={name} onValueChange={setName} maxLength={80} required />
                  </Field>
                  <Field className="project-field">
                    <FieldLabel>Category</FieldLabel>
                    <Select
                      items={CATEGORIES.map(([value, label]) => ({ value, label }))}
                      value={category}
                      onValueChange={(next) => setCategory(typeof next === 'string' ? next : category)}
                    >
                      <SelectTrigger className="project-input project-select">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent />
                    </Select>
                  </Field>
                </div>
                <Field className="project-field">
                  <FieldLabel>One-line introduction</FieldLabel>
                  <Input className="project-input" value={tagline} onValueChange={setTagline} placeholder="What does your project help people do?" maxLength={140} minLength={10} required />
                  <span className="project-field-help">10–140 characters. Avoid slogans that do not explain the project.</span>
                </Field>
                <Field className="project-field">
                  <FieldLabel>Project description</FieldLabel>
                  <Textarea className="project-input project-textarea" value={description} onValueChange={setDescription} placeholder="Explain what the project does, who it is for and what makes it useful." minLength={40} maxLength={2000} required rows={5} />
                  <span className="project-field-help">40–2,000 characters.</span>
                </Field>
                <Field className="project-field">
                  <FieldLabel>Project website <span className="project-optional">Optional</span></FieldLabel>
                  <Input className="project-input" type="url" value={websiteUrl} onValueChange={setWebsiteUrl} placeholder="https://your-project.dev" />
                </Field>
                <Field className="project-field">
                  <FieldLabel>Skills and technologies</FieldLabel>
                  <Input className="project-input" value={skillsText} onValueChange={setSkillsText} placeholder="TypeScript, React, Cloudflare Workers" />
                  <span className="project-field-help">Separate values with commas. Repository topics are prefilled where available.</span>
                </Field>
                <fieldset className="project-field project-checkbox-fieldset">
                  <legend className="project-field-label">What kind of contributions are welcome?</legend>
                  <div className="project-checkbox-grid">
                    {CONTRIBUTION_TYPES.map(([value, label]) => (
                      <label className="project-checkbox-label" key={value}>
                        <Checkbox
                          checked={contributionTypes.includes(value)}
                          onCheckedChange={() => toggleContributionType(value)}
                        >
                          <CheckboxIndicator>
                            <span aria-hidden="true">✓</span>
                          </CheckboxIndicator>
                        </Checkbox>
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="project-publish-note">
                  <span aria-hidden="true">ⓘ</span>
                  <p>Your listing will be public. Kindred stores the project description and repository metadata. The source code and issues stay on GitHub.</p>
                </div>
                {formError && (
                  <div className="project-form-error" role="alert">
                    <p>{formError}</p>
                    {needsGitHubAccess && (
                      <div className="project-permission-help">
                        <a href="/auth/connect-repositories?next=%2Fprojects%2Fnew" className="project-text-link">Connect repository access →</a>
                        <small>GitHub requests public_repo and read:org. public_repo includes write access to public repositories. Kindred uses it to verify repository permissions and read project information. It does not change source files.</small>
                      </div>
                    )}
                  </div>
                )}
                <div className="project-form-actions">
                  <Button className="kindred-button kindred-button-secondary" type="button" onClick={() => setVerifiedRepo(null)}>Back</Button>
                  <Button className="kindred-button kindred-button-primary" type="submit" disabled={createMutation.isPending}>
                    {createMutation.isPending ? 'Publishing…' : 'Publish project'} <span aria-hidden="true">→</span>
                  </Button>
                </div>
              </form>
            </>
          )}
          {formError && !verifiedRepo && (
            <div className="project-form-error" role="alert">
              <p>{formError}</p>
              {needsGitHubAccess && (
                <div className="project-permission-help">
                  <p>If you maintain this repository, connect the additional GitHub permissions needed to verify access.</p>
                  <a href="/auth/connect-repositories?next=%2Fprojects%2Fnew" className="project-text-link">Connect repository access →</a>
                  <small>GitHub will request public_repo and read:org. The public_repo scope includes write access to public repositories, while read:org reads organization membership. Kindred uses repository access to verify maintainership and read repository metadata and issues. It does not change source files.</small>
                </div>
              )}
            </div>
          )}
        </section>
        <p className="project-form-footnote">By publishing, you confirm you have permission to represent this repository on Kindred.</p>
      </div>
    </AppLayout>
  )
}
