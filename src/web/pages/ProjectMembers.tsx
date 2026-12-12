import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@ui-sdk/react/button'
import { Input } from '@ui-sdk/react/input'
import { Textarea } from '@ui-sdk/react/textarea'
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { AppLayout } from '../components/AppLayout'
import { useProjectQuery } from '../api/projects'
import {
  useApproveRequestMutation,
  useDeclineRequestMutation,
  useInviteMutation,
  useMembersQuery,
  useMembershipOverviewQuery,
  useMembershipRequestsQuery,
  useMembershipSettingsMutation,
  useMembershipSettingsQuery,
  useProjectInvitationsQuery,
  useRemoveMemberMutation,
  useRevokeInvitationMutation,
} from '../api/membership'
import type { MembershipSettingsInput } from '../api/membership'
import {
  EXPERIENCE_LEVEL_LABELS,
  INTEREST_AREA_LABELS,
  invitationStatusLabel,
  membershipStatusLabel,
} from '../lib/membershipState'
import type { JoiningPolicy, KindredProject, MembershipSettings, ProjectMember } from '../../shared/types'

function readableError(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

const POLICY_OPTIONS: Array<{ value: JoiningPolicy; label: string }> = [
  { value: 'open', label: 'Open membership — anyone can join immediately' },
  { value: 'approval', label: 'Approval required — review each application' },
  { value: 'invitation', label: 'Invitation only — maintainers invite members' },
]

const EXPIRY_OPTIONS = [
  { value: '7', label: 'Expires in 7 days' },
  { value: '30', label: 'Expires in 30 days' },
  { value: '90', label: 'Expires in 90 days' },
]

const COMMUNITY_TYPES: Array<[string, string]> = [
  ['discord', 'Discord'],
  ['slack', 'Slack'],
  ['discussions', 'Discussions'],
  ['docs', 'Documentation'],
  ['forum', 'Community forum'],
  ['other', 'Other'],
]

function InterestChips({ areas }: { areas: ProjectMember['interestAreas'] }) {
  if (areas.length === 0) return null
  return (
    <div className="project-chip-row">
      {areas.map((area) => <span className="project-chip" key={area}>{INTEREST_AREA_LABELS[area] ?? area}</span>)}
    </div>
  )
}

function OverviewStrip({ projectId, enabled }: { projectId: string; enabled: boolean }) {
  const overviewQuery = useMembershipOverviewQuery(projectId, enabled)
  const overview = overviewQuery.data
  if (!enabled || overviewQuery.isPending) return null
  if (overviewQuery.isError || !overview) return null
  return (
    <div className="project-detail-stats project-membership-overview" aria-label="Membership overview">
      <div><span>Active members</span><strong>{overview.totalActiveMembers}</strong></div>
      <div><span>Pending requests</span><strong>{overview.pendingRequests}</strong></div>
      <div><span>New in 30 days</span><strong>{overview.newMembers30d}</strong></div>
      <div><span>Public members</span><strong>{overview.publicMembers}</strong></div>
    </div>
  )
}

function MembersTab({ projectId, policy }: { projectId: string; policy: JoiningPolicy }) {
  const membersQuery = useMembersQuery(projectId)
  const removeMutation = useRemoveMemberMutation(projectId)
  const [error, setError] = useState('')
  const members = membersQuery.data?.members ?? []

  async function remove(member: ProjectMember) {
    setError('')
    try {
      await removeMutation.mutateAsync(member.userId)
    } catch (cause) {
      setError(readableError(cause))
    }
  }

  return (
    <div>
      {membersQuery.isPending && <div className="project-loading" role="status">Loading members…</div>}
      {membersQuery.isError && <div className="project-inline-error" role="alert">{readableError(membersQuery.error)}</div>}
      {membersQuery.isSuccess && members.length === 0 && (
        <div className="project-empty">
          <h2>No active members yet.</h2>
          <p>{policy === 'open' ? 'Contributors can join from the project page right away.' : 'Approve requests or invite contributors to grow the team.'}</p>
        </div>
      )}
      <div className="project-issue-list">
        {members.map((member) => (
          <article className="project-issue-row" key={member.id}>
            <div className="project-issue-icon" aria-hidden="true">{member.userLogin.slice(0, 1).toUpperCase()}</div>
            <div className="project-issue-copy">
              <a href={`https://github.com/${member.userLogin}`} target="_blank" rel="noreferrer">@{member.userLogin}</a>
              <span>
                {membershipStatusLabel(member)} · Joined {member.joinedAt ? new Date(member.joinedAt).toLocaleDateString() : 'recently'}
                {member.experienceLevel ? ` · ${EXPERIENCE_LEVEL_LABELS[member.experienceLevel] ?? member.experienceLevel}` : ''}
                {member.isPublic ? ' · Public profile shown' : ' · Profile private'}
              </span>
              <InterestChips areas={member.interestAreas} />
            </div>
            <Button
              type="button"
              className="project-small-button project-danger-link"
              disabled={removeMutation.isPending}
              onClick={() => void remove(member)}
            >
              Remove
            </Button>
          </article>
        ))}
      </div>
      {error && <p className="project-form-error" role="alert">{error}</p>}
    </div>
  )
}

function RequestsTab({ project }: { project: KindredProject }) {
  const requestsQuery = useMembershipRequestsQuery(project.id)
  const approveMutation = useApproveRequestMutation(project.id)
  const declineMutation = useDeclineRequestMutation(project.id)
  const inviteMutation = useInviteMutation(project.id)
  const [error, setError] = useState('')
  const requests = requestsQuery.data?.requests ?? []

  async function act(action: () => Promise<unknown>) {
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(readableError(cause))
    }
  }

  return (
    <div>
      {requestsQuery.isPending && <div className="project-loading" role="status">Loading requests…</div>}
      {requestsQuery.isError && <div className="project-inline-error" role="alert">{readableError(requestsQuery.error)}</div>}
      {requestsQuery.isSuccess && requests.length === 0 && (
        <div className="project-empty">
          <h2>No pending requests.</h2>
          <p>Applications from contributors who want to join will appear here.</p>
        </div>
      )}
      <div className="project-issue-list">
        {requests.map((request) => (
          <article className="project-issue-row" key={request.id}>
            <div className="project-issue-icon" aria-hidden="true">{request.userLogin.slice(0, 1).toUpperCase()}</div>
            <div className="project-issue-copy">
              <a href={`https://github.com/${request.userLogin}`} target="_blank" rel="noreferrer">@{request.userLogin}</a>
              <span>
                Requested {request.requestedAt ? new Date(request.requestedAt).toLocaleDateString() : 'recently'}
                {request.experienceLevel ? ` · ${EXPERIENCE_LEVEL_LABELS[request.experienceLevel] ?? request.experienceLevel}` : ''}
              </span>
              {request.introduction && <p className="project-muted-copy">{request.introduction}</p>}
              <InterestChips areas={request.interestAreas} />
            </div>
            <div className="project-card-footer-actions">
              {project.joiningPolicy === 'invitation' ? (
                <Button
                  type="button"
                  className="project-small-button kindred-button kindred-button-primary"
                  disabled={inviteMutation.isPending}
                  onClick={() => void act(() => inviteMutation.mutateAsync({ login: request.userLogin }))}
                >
                  Send invitation
                </Button>
              ) : (
                <Button
                  type="button"
                  className="project-small-button kindred-button kindred-button-primary"
                  disabled={approveMutation.isPending}
                  onClick={() => void act(() => approveMutation.mutateAsync(request.id))}
                >
                  Approve
                </Button>
              )}
              <Button
                type="button"
                className="project-small-button project-danger-link"
                disabled={declineMutation.isPending}
                onClick={() => void act(() => declineMutation.mutateAsync(request.id))}
              >
                Decline
              </Button>
            </div>
          </article>
        ))}
      </div>
      {error && <p className="project-form-error" role="alert">{error}</p>}
    </div>
  )
}

function InvitationsTab({ projectId }: { projectId: string }) {
  const invitationsQuery = useProjectInvitationsQuery(projectId)
  const inviteMutation = useInviteMutation(projectId)
  const revokeMutation = useRevokeInvitationMutation(projectId)
  const [login, setLogin] = useState('')
  const [expiry, setExpiry] = useState('30')
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const invitations = invitationsQuery.data?.invitations ?? []

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setFeedback('')
    const trimmed = login.trim().replace(/^@/, '')
    if (!trimmed) {
      setError('Enter the GitHub username to invite.')
      return
    }
    try {
      await inviteMutation.mutateAsync({ login: trimmed, expiresInDays: Number(expiry) })
      setFeedback(`Invitation created for @${trimmed}. They will see it on the project page.`)
      setLogin('')
    } catch (cause) {
      setError(readableError(cause))
    }
  }

  return (
    <div>
      <form className="project-registration-form project-invite-form" onSubmit={(event) => void invite(event)}>
        <Field className="project-field">
          <FieldLabel>Invite a Kindred member by GitHub username</FieldLabel>
          <Input
            className="project-input"
            value={login}
            onValueChange={setLogin}
            placeholder="e.g. octocat"
            maxLength={64}
          />
        </Field>
        <Field className="project-field">
          <FieldLabel>Expiration</FieldLabel>
          <Select
            items={EXPIRY_OPTIONS}
            value={expiry}
            onValueChange={(next) => { if (typeof next === 'string') setExpiry(next) }}
          >
            <SelectTrigger className="project-input project-select" aria-label="Invitation expiration"><SelectValue /></SelectTrigger>
            <SelectContent />
          </Select>
        </Field>
        <Button className="kindred-button kindred-button-primary" type="submit" disabled={inviteMutation.isPending}>
          {inviteMutation.isPending ? 'Sending…' : 'Send invitation'}
        </Button>
      </form>
      {feedback && <p className="project-feedback" role="status">{feedback}</p>}
      {error && <p className="project-form-error" role="alert">{error}</p>}

      {invitationsQuery.isPending && <div className="project-loading" role="status">Loading invitations…</div>}
      {invitationsQuery.isError && <div className="project-inline-error" role="alert">{readableError(invitationsQuery.error)}</div>}
      {invitationsQuery.isSuccess && invitations.length === 0 && (
        <div className="project-empty">
          <h2>No invitations yet.</h2>
          <p>Invite a contributor above. Each invitation is single-use and expires automatically.</p>
        </div>
      )}
      <div className="project-issue-list">
        {invitations.map((invitation) => (
          <article className="project-issue-row" key={invitation.id}>
            <div className="project-issue-icon" aria-hidden="true">{invitation.invitedLogin.slice(0, 1).toUpperCase()}</div>
            <div className="project-issue-copy">
              <a href={`https://github.com/${invitation.invitedLogin}`} target="_blank" rel="noreferrer">@{invitation.invitedLogin}</a>
              <span>
                {invitationStatusLabel(invitation)} · Sent {new Date(invitation.createdAt).toLocaleDateString()} · Expires {new Date(invitation.expiresAt).toLocaleDateString()}
              </span>
            </div>
            {invitation.status === 'pending' && (
              <Button
                type="button"
                className="project-small-button project-danger-link"
                disabled={revokeMutation.isPending}
                onClick={() => void revokeMutation.mutateAsync(invitation.id).catch((cause) => setError(readableError(cause)))}
              >
                Revoke
              </Button>
            )}
          </article>
        ))}
      </div>
    </div>
  )
}

function OnboardingEditor({ projectId, items, onItems }: {
  projectId: string
  items: Array<{ id: string; label: string }>
  onItems: (items: Array<{ id: string; label: string }>) => void
}) {
  function add() {
    onItems([...items, { id: crypto.randomUUID(), label: '' }])
  }
  function rename(index: number, label: string) {
    onItems(items.map((item, i) => (i === index ? { ...item, label } : item)))
  }
  function removeAt(index: number) {
    onItems(items.filter((_, i) => i !== index))
  }
  return (
    <div className="project-detail-subsection">
      <div className="project-card-section-heading">
        <div><h3>Onboarding checklist</h3></div>
        <Button type="button" className="project-small-button kindred-button kindred-button-secondary" onClick={add}>Add item</Button>
      </div>
      {items.length === 0 && <p className="project-muted-copy">No checklist items. New members see a default list until you customize one.</p>}
      <div className="project-onboarding-list">
        {items.map((item, index) => (
          <div className="project-onboarding-editor-row" key={item.id}>
            <Input
              className="project-input"
              value={item.label}
              onValueChange={(label) => rename(index, label)}
              placeholder={`Step ${index + 1}, e.g. Read the contribution guidelines`}
              maxLength={140}
              aria-label={`Onboarding step ${index + 1}`}
            />
            <Button type="button" className="project-small-button project-danger-link" onClick={() => removeAt(index)}>Remove</Button>
          </div>
        ))}
      </div>
      <p className="project-field-help">Saving replaces the checklist for this project. Member progress on removed items is dropped. Keep at least one item, or leave the list untouched to keep the current one.</p>
    </div>
  )
}

function CommunityLinksEditor({ links, onLinks }: {
  links: Array<{ type: string; label: string; url: string }>
  onLinks: (links: Array<{ type: string; label: string; url: string }>) => void
}) {
  function add() {
    onLinks([...links, { type: 'discord', label: '', url: '' }])
  }
  function update(index: number, patch: Partial<{ type: string; label: string; url: string }>) {
    onLinks(links.map((link, i) => (i === index ? { ...link, ...patch } : link)))
  }
  return (
    <div className="project-detail-subsection">
      <div className="project-card-section-heading">
        <div><h3>Community links</h3></div>
        <Button type="button" className="project-small-button kindred-button kindred-button-secondary" onClick={add}>Add link</Button>
      </div>
      {links.length === 0 && <p className="project-muted-copy">Public links shown on the project page, e.g. Discord or GitHub Discussions.</p>}
      <div className="project-onboarding-list">
        {links.map((link, index) => (
          <div className="project-onboarding-editor-row project-community-editor-row" key={index}>
            <Select
              items={COMMUNITY_TYPES.map(([value, label]) => ({ value, label }))}
              value={link.type}
              onValueChange={(next) => { if (typeof next === 'string') update(index, { type: next }) }}
            >
              <SelectTrigger className="project-input project-select" aria-label="Link type"><SelectValue /></SelectTrigger>
              <SelectContent />
            </Select>
            <Input
              className="project-input"
              value={link.label}
              onValueChange={(label) => update(index, { label })}
              placeholder="Label"
              maxLength={40}
              aria-label="Link label"
            />
            <Input
              className="project-input"
              type="url"
              value={link.url}
              onValueChange={(url) => update(index, { url })}
              placeholder="https://"
              aria-label="Link URL"
            />
            <Button type="button" className="project-small-button project-danger-link" onClick={() => onLinks(links.filter((_, i) => i !== index))}>Remove</Button>
          </div>
        ))}
      </div>
    </div>
  )
}

function SettingsTab({ project, settings }: { project: KindredProject; settings: MembershipSettings }) {
  const settingsMutation = useMembershipSettingsMutation(project.id)
  const [policy, setPolicy] = useState<JoiningPolicy>(settings.joiningPolicy)
  const [guidelines, setGuidelines] = useState(settings.contributionGuidelines ?? '')
  const [onboardingItems, setOnboardingItems] = useState<Array<{ id: string; label: string }>>(
    () => settings.onboardingItems.map((item) => ({ id: item.id, label: item.label })),
  )
  const [communityLinks, setCommunityLinks] = useState<Array<{ type: string; label: string; url: string }>>(
    () => settings.communityLinks.map((link) => ({ type: link.type, label: link.label, url: link.url })),
  )
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setFeedback('')
    const cleanedLinks = communityLinks
      .filter((link) => link.url.trim().length > 0)
      .map((link) => ({ ...link, url: link.url.trim() }))
    for (const link of cleanedLinks) {
      if (!/^https:\/\//.test(link.url)) {
        setError('Community links must start with https://')
        return
      }
    }
    const cleanedItems = onboardingItems
      .map((item) => ({ ...item, label: item.label.trim() }))
      .filter((item) => item.label.length > 0)
    if (cleanedItems.length > 0 && cleanedItems.some((item) => !/^[a-z0-9-]+$/.test(item.id))) {
      setError('Each checklist item needs an id made of lowercase letters, numbers and dashes.')
      return
    }
    try {
      const input: MembershipSettingsInput = { joiningPolicy: policy }
      if (guidelines.trim()) input.contributionGuidelines = guidelines.trim()
      input.communityLinks = cleanedLinks.map((link) => ({ type: link.type, label: link.label || link.type, url: link.url }))
      if (cleanedItems.length > 0) input.onboardingItems = cleanedItems
      await settingsMutation.mutateAsync(input)
      setFeedback('Membership settings saved.')
    } catch (cause) {
      setError(readableError(cause))
    }
  }

  return (
    <form className="project-registration-form" onSubmit={(event) => void save(event)}>
      <div className="project-detail-subsection">
        <h3>Membership policy</h3>
        <Field className="project-field">
          <FieldLabel>How can contributors join this project?</FieldLabel>
          <Select
            items={POLICY_OPTIONS}
            value={policy}
            onValueChange={(next) => { if (typeof next === 'string') setPolicy(next as JoiningPolicy) }}
          >
            <SelectTrigger className="project-input project-select" aria-label="Membership policy"><SelectValue /></SelectTrigger>
            <SelectContent />
          </Select>
        </Field>
      </div>
      <Field className="project-field">
        <FieldLabel>Contribution guidelines (shown on the public project page)</FieldLabel>
        <Textarea
          className="project-input project-textarea"
          value={guidelines}
          onValueChange={setGuidelines}
          rows={4}
          maxLength={2000}
          placeholder="How to pick an issue, coding standards, review expectations…"
        />
      </Field>
      <OnboardingEditor projectId={project.id} items={onboardingItems} onItems={setOnboardingItems} />
      <CommunityLinksEditor links={communityLinks} onLinks={setCommunityLinks} />
      {feedback && <p className="project-feedback" role="status">{feedback}</p>}
      {error && <p className="project-form-error" role="alert">{error}</p>}
      <div className="project-form-actions">
        <Button className="kindred-button kindred-button-primary" type="submit" disabled={settingsMutation.isPending}>
          {settingsMutation.isPending ? 'Saving…' : 'Save membership settings'}
        </Button>
      </div>
    </form>
  )
}

function SettingsTabLoader({ project }: { project: KindredProject }) {
  const settingsQuery = useMembershipSettingsQuery(project.id)
  if (settingsQuery.isPending) return <div className="project-loading" role="status">Loading settings…</div>
  if (settingsQuery.isError || !settingsQuery.data) {
    return (
      <div className="project-inline-error" role="alert">
        <span>{readableError(settingsQuery.error)}</span>
        <Button type="button" onClick={() => void settingsQuery.refetch()}>Try again</Button>
      </div>
    )
  }
  return <SettingsTab project={project} settings={settingsQuery.data} />
}

export function ProjectMembers() {
  const { slug = '' } = useParams()
  const projectQuery = useProjectQuery(slug)
  const project = projectQuery.data?.project
  const isMaintainer = project?.maintainerRole !== null && project?.maintainerRole !== undefined

  if (projectQuery.isPending) {
    return <AppLayout section="Project members"><div className="project-loading" role="status">Loading project…</div></AppLayout>
  }
  if (projectQuery.isError || !project) {
    return (
      <AppLayout section="Project members">
        <div className="project-error project-error-block" role="alert">
          <div><h2>Project could not be loaded.</h2><p>{readableError(projectQuery.error)}</p></div>
          <Button type="button" onClick={() => void projectQuery.refetch()}>Try again</Button>
          <Link to="/projects/mine">Back to my projects</Link>
        </div>
      </AppLayout>
    )
  }
  if (!isMaintainer) {
    return (
      <AppLayout section="Project members">
        <div className="project-error project-error-block" role="alert">
          <div><h2>Maintainers only.</h2><p>The members dashboard is available to the project owner and authorized maintainers.</p></div>
          <Link to={`/projects/${project.slug}`} className="kindred-button kindred-button-primary">Back to the project page</Link>
        </div>
      </AppLayout>
    )
  }

  return (
    <AppLayout section="Project members">
      <div className="project-detail-page">
        <Link to={`/projects/${project.slug}`} className="project-back-link">← Project page</Link>
        <header className="project-detail-hero">
          <div className="project-detail-avatar" aria-hidden="true">{project.name.slice(0, 1).toUpperCase()}</div>
          <div className="project-detail-heading">
            <p className="overline">MEMBERS DASHBOARD</p>
            <h1>{project.name}</h1>
            <p className="project-detail-tagline">Review applications, manage members and configure how people join.</p>
          </div>
        </header>

        <OverviewStrip projectId={project.id} enabled />

        <Tabs value="members">
          <TabsList aria-label="Member management" className="project-tabs-list">
            <TabsTab value="members">Active members</TabsTab>
            <TabsTab value="requests">Pending requests</TabsTab>
            <TabsTab value="invitations">Invitations</TabsTab>
            <TabsTab value="settings">Membership settings</TabsTab>
          </TabsList>
          <TabsPanel value="members"><MembersTab projectId={project.id} policy={project.joiningPolicy} /></TabsPanel>
          <TabsPanel value="requests"><RequestsTab project={project} /></TabsPanel>
          <TabsPanel value="invitations"><InvitationsTab projectId={project.id} /></TabsPanel>
          <TabsPanel value="settings"><SettingsTabLoader project={project} /></TabsPanel>
        </Tabs>
      </div>
    </AppLayout>
  )
}
