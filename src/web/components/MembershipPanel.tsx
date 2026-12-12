import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@ui-sdk/react/button'
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { Textarea } from '@ui-sdk/react/textarea'
import { useAuth } from '../hooks/useAuth'
import {
  useFollowProjectMutation,
  useJoinProjectMutation,
  useLeaveProjectMutation,
  useMembershipQuery,
  useRespondToInvitationMutation,
  useSubmitJoinRequestMutation,
  useUnfollowProjectMutation,
  useWithdrawJoinRequestMutation,
} from '../api/membership'
import {
  deriveMembershipView,
  EXPERIENCE_LEVEL_LABELS,
  INTEREST_AREA_LABELS,
} from '../lib/membershipState'
import { INTEREST_AREA_KEYS } from '../../shared/types'
import type { InterestArea, KindredProject } from '../../shared/types'

function readableError(error: unknown): string {
  if (!(error instanceof Error)) return 'Something went wrong. Try again.'
  if (error.message === 'already_member') return 'You are already a member of this project.'
  if (error.message === 'request_pending') return 'You already have a pending request for this project.'
  if (error.message === 'join_requires_request') return 'This project reviews membership requests before joining.'
  return error.message
}

const EXPERIENCE_OPTIONS = Object.entries(EXPERIENCE_LEVEL_LABELS)
  .map(([value, label]) => ({ value, label }))

/**
 * The join/follow/leave panel for the project page. Reads one membership
 * query and lets the API arbitrate every state transition.
 */
export function MembershipPanel({ project }: { project: KindredProject }) {
  const { user } = useAuth()
  const signedIn = user !== null
  const isMaintainer = project.maintainerRole !== null && project.maintainerRole !== undefined
  const membershipQuery = useMembershipQuery(project.id, signedIn)
  const context = membershipQuery.data
  const view = deriveMembershipView({ signedIn, isMaintainer, context })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [feedback, setFeedback] = useState('')

  const joinMutation = useJoinProjectMutation(project.id)
  const leaveMutation = useLeaveProjectMutation(project.id)
  const followMutation = useFollowProjectMutation(project.id)
  const unfollowMutation = useUnfollowProjectMutation()
  const withdrawMutation = useWithdrawJoinRequestMutation(project.id)
  const respondMutation = useRespondToInvitationMutation(project.id)

  async function runAction(action: () => Promise<unknown>, success: string) {
    setFeedback('')
    try {
      await action()
      setFeedback(success)
    } catch (cause) {
      setFeedback(readableError(cause))
    }
  }

  const busy = joinMutation.isPending || leaveMutation.isPending
    || followMutation.isPending || unfollowMutation.isPending
    || withdrawMutation.isPending || respondMutation.isPending

  return (
    <section className="project-manage-card project-membership-card" aria-label="Project membership">
      <div className="project-card-section-heading">
        <div>
          <p className="overline">JOIN THIS PROJECT</p>
          <h2>Membership</h2>
          <p className="project-muted-copy">{joinPolicyCopy(project.joiningPolicy)}</p>
        </div>
      </div>

      {view.joinState.kind === 'anonymous' && (
        <p className="project-membership-copy">
          <a href={`/auth/login?next=${encodeURIComponent(`/projects/${project.slug}`)}`} className="kindred-button kindred-button-primary">
            Sign in to join
          </a>
        </p>
      )}

      {view.joinState.kind === 'manage' && (
        <div className="project-membership-copy">
          <p className="project-muted-copy">You maintain this project. Contributor actions live in the members dashboard.</p>
          <Link to={`/projects/${project.slug}/members`} className="kindred-button kindred-button-primary">View members</Link>
        </div>
      )}

      {view.joinState.kind === 'joined' && (
        <div className="project-membership-copy">
          <div className="project-membership-status-row">
            <span className="project-membership-badge project-membership-badge-active">Joined</span>
            <Link to={`/projects/${project.slug}/workspace`} className="kindred-button kindred-button-primary">Open project workspace</Link>
          </div>
          <Button
            type="button"
            className="project-text-link project-danger-link"
            disabled={busy}
            onClick={() => void runAction(() => leaveMutation.mutateAsync(), 'You left the project.')}
          >
            Leave project
          </Button>
        </div>
      )}

      {view.joinState.kind === 'pending' && (
        <div className="project-membership-copy">
          <div className="project-membership-status-row">
            <span className="project-membership-badge project-membership-badge-pending">Request pending</span>
            <Button
              type="button"
              className="project-text-link project-danger-link"
              disabled={busy}
              onClick={() => void runAction(() => withdrawMutation.mutateAsync(), 'Request withdrawn.')}
            >
              Withdraw request
            </Button>
          </div>
          <p className="project-muted-copy">The maintainers will review your request.</p>
        </div>
      )}

      {view.joinState.kind === 'invitation' && context?.invitation && (
        <div className="project-membership-copy">
          <p>
            You have been invited to join <strong>{context.invitation.projectName}</strong>.
            {' '}The invitation expires {new Date(context.invitation.expiresAt).toLocaleDateString()}.
          </p>
          <div className="project-membership-status-row">
            <Button
              type="button"
              className="kindred-button kindred-button-primary"
              disabled={busy}
              onClick={() => void runAction(
                () => respondMutation.mutateAsync({ invitationId: context.invitation!.id, accept: true }),
                'Welcome aboard. You are now a member.',
              )}
            >
              Accept invitation
            </Button>
            <Button
              type="button"
              className="kindred-button kindred-button-secondary"
              disabled={busy}
              onClick={() => void runAction(
                () => respondMutation.mutateAsync({ invitationId: context.invitation!.id, accept: false }),
                'Invitation declined.',
              )}
            >
              Decline
            </Button>
          </div>
        </div>
      )}

      {(view.joinState.kind === 'join' || view.joinState.kind === 'request') && (
        <div className="project-membership-copy">
          <div className="project-membership-status-row">
            {view.joinState.kind === 'join' ? (
              <Button
                type="button"
                className="kindred-button kindred-button-primary"
                disabled={busy}
                onClick={() => void runAction(() => joinMutation.mutateAsync({}), 'Welcome aboard. You are now a member.')}
              >
                Join project
              </Button>
            ) : (
              <Button
                type="button"
                className="kindred-button kindred-button-primary"
                disabled={busy}
                onClick={() => setDialogOpen(true)}
              >
                {view.joinState.kind === 'request' && view.joinState.policy === 'invitation'
                  ? 'Request an invitation'
                  : 'Request to join'}
              </Button>
            )}
            <FollowToggle
              following={view.following}
              busy={busy}
              onFollow={() => void runAction(() => followMutation.mutateAsync(), 'Following this project.')}
              onUnfollow={() => void runAction(() => unfollowMutation.mutateAsync(project.id), 'Unfollowed this project.')}
            />
          </div>
        </div>
      )}

      {view.following && (view.joinState.kind === 'joined' || view.joinState.kind === 'pending') && (
        <div className="project-membership-status-row project-membership-follow-row">
          <span className="project-membership-badge">Following</span>
          <Button
            type="button"
            className="project-text-link"
            disabled={busy}
            onClick={() => void runAction(() => unfollowMutation.mutateAsync(project.id), 'Unfollowed this project.')}
          >
            Unfollow
          </Button>
        </div>
      )}

      {!view.following && (view.joinState.kind === 'joined' || view.joinState.kind === 'pending') && (
        <div className="project-membership-status-row project-membership-follow-row">
          <Button
            type="button"
            className="kindred-button kindred-button-secondary"
            disabled={busy}
            onClick={() => void runAction(() => followMutation.mutateAsync(), 'Following this project.')}
          >
            Follow project
          </Button>
        </div>
      )}

      {feedback && <p className="project-form-error" role="status">{feedback}</p>}
      {membershipQuery.isError && signedIn && (
        <p className="project-inline-error" role="alert">
          Your membership status could not be loaded.
          {' '}<Button type="button" className="project-text-link" onClick={() => void membershipQuery.refetch()}>Try again</Button>
        </p>
      )}

      <JoinApplicationDialog
        project={project}
        policy={view.joinState.kind === 'request' ? view.joinState.policy : 'approval'}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
      />
    </section>
  )
}

function joinPolicyCopy(policy: KindredProject['joiningPolicy']): string {
  switch (policy) {
    case 'open': return 'Open membership: join immediately and start contributing.'
    case 'approval': return 'Approval required: send a short application for the maintainers to review.'
    case 'invitation': return 'Invitation only: ask the maintainers for an invitation.'
  }
}

function FollowToggle({ following, busy, onFollow, onUnfollow }: {
  following: boolean
  busy: boolean
  onFollow: () => void
  onUnfollow: () => void
}) {
  return following ? (
    <span className="project-membership-status-row">
      <span className="project-membership-badge">Following</span>
      <Button type="button" className="project-text-link" disabled={busy} onClick={onUnfollow}>Unfollow</Button>
    </span>
  ) : (
    <Button type="button" className="kindred-button kindred-button-secondary" disabled={busy} onClick={onFollow}>
      Follow
    </Button>
  )
}

const AREA_OPTIONS: Array<{ value: InterestArea; label: string }> = INTEREST_AREA_KEYS
  .map((area) => ({ value: area, label: INTEREST_AREA_LABELS[area] ?? area }))

function JoinApplicationDialog({ project, policy, open, onOpenChange }: {
  project: KindredProject
  policy: 'approval' | 'invitation'
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [areas, setAreas] = useState<InterestArea[]>([])
  const [experience, setExperience] = useState('')
  const [introduction, setIntroduction] = useState('')
  const [error, setError] = useState('')
  const submitMutation = useSubmitJoinRequestMutation(project.id)

  function toggleArea(area: InterestArea) {
    setAreas((current) => current.includes(area) ? current.filter((item) => item !== area) : [...current, area])
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (areas.length === 0) {
      setError('Choose at least one area of interest.')
      return
    }
    if (!experience) {
      setError('Choose your experience level.')
      return
    }
    try {
      await submitMutation.mutateAsync({ interestAreas: areas, experienceLevel: experience, introduction })
      onOpenChange(false)
    } catch (cause) {
      setError(readableError(cause))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="project-join-dialog">
        <div data-slot="stack">
          <DialogTitle>{policy === 'invitation' ? 'Request an invitation' : 'Request to join'}</DialogTitle>
          <DialogDescription>
            {policy === 'invitation'
              ? `Tell the maintainers of ${project.name} why you would like an invitation.`
              : `Tell the maintainers of ${project.name} a little about yourself.`}
          </DialogDescription>
        </div>
        <form className="project-registration-form" onSubmit={(event) => void submit(event)}>
          <fieldset className="project-checkbox-fieldset">
            <legend className="project-field-label">Areas of interest</legend>
            <div className="project-checkbox-grid">
              {AREA_OPTIONS.map((option) => (
                <label className="project-checkbox-label" key={option.value}>
                  <Checkbox
                    checked={areas.includes(option.value)}
                    onCheckedChange={() => toggleArea(option.value)}
                  >
                    <CheckboxIndicator><span aria-hidden="true">✓</span></CheckboxIndicator>
                  </Checkbox>
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <Field className="project-field">
            <FieldLabel>Experience level</FieldLabel>
            <Select
              items={[
                { value: 'none', label: 'Choose your level', disabled: true },
                ...EXPERIENCE_OPTIONS,
              ]}
              value={experience || 'none'}
              onValueChange={(next) => { if (typeof next === 'string' && next !== 'none') setExperience(next) }}
            >
              <SelectTrigger className="project-input project-select" aria-label="Experience level">
                <SelectValue />
              </SelectTrigger>
              <SelectContent />
            </Select>
          </Field>
          <Field className="project-field">
            <FieldLabel>Introduction (optional)</FieldLabel>
            <Textarea
              className="project-input project-textarea"
              value={introduction}
              onValueChange={setIntroduction}
              rows={4}
              maxLength={1000}
              placeholder="Why this project, what you want to contribute, relevant experience."
            />
          </Field>
          {error && <p className="project-form-error" role="alert">{error}</p>}
          <div className="project-form-actions">
            <DialogClose className="kindred-button kindred-button-secondary" type="button">Cancel</DialogClose>
            <Button className="kindred-button kindred-button-primary" type="submit" disabled={submitMutation.isPending}>
              {submitMutation.isPending ? 'Sending…' : 'Send request'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
