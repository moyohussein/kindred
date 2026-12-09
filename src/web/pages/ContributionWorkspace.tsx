import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@ui-sdk/react/button'
import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import { Input } from '@ui-sdk/react/input'
import { Textarea } from '@ui-sdk/react/textarea'
import {
  Progress,
  ProgressIndicator,
  ProgressTrack,
} from '@ui-sdk/react/progress'
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@ui-sdk/react/alert-dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { AppLayout } from '../components/AppLayout'
import { Badge } from '../components/Badge'
import { STATUS_LABELS, STATUS_ORDER } from '../lib/contributionStatus'
import { useContributionQuery } from '../api/queries'
import {
  useAddStepMutation,
  useContributionPatchMutation,
  useDeleteStepMutation,
  useRegeneratePlanMutation,
  useReorderStepsMutation,
  useUpdateStepMutation,
} from '../api/mutations'
import { ApiError } from '../api/client'
import type {
  ContributionEvent,
  ContributionStatus,
  ContributionStep,
} from '../../shared/types'

const EVENT_LABELS: Record<string, string> = {
  status_change: 'Status changed',
  pull_request_linked: 'Pull request linked',
  step_added: 'Checklist step added',
  plan_regenerated: 'Plan regenerated',
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error'

function formatDay(value: number): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'recently'
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
  }).format(date)
}

function formatEvent(event: ContributionEvent): string {
  if (event.eventType === 'status_change') {
    const from = event.fromValue ? STATUS_LABELS[event.fromValue as ContributionStatus] ?? event.fromValue : null
    const to = event.toValue ? STATUS_LABELS[event.toValue as ContributionStatus] ?? event.toValue : event.toValue
    return from ? `${from} → ${to}` : `Started as ${to}`
  }
  if (event.eventType === 'pull_request_linked') return 'Pull request link updated'
  if (event.eventType === 'step_added') return `Added step: ${event.toValue}`
  return event.eventType
}

function planSourceLabel(source: string): string {
  if (source === 'ai') return 'AI-generated'
  if (source === 'template') return 'Kindred template'
  return 'From your saved issue'
}

export function ContributionWorkspace() {
  const { issueId = '' } = useParams()

  // React Query owns the workspace document; every mutation below patches this
  // cache entry, so the page never keeps a second copy of the server state.
  const detailQuery = useContributionQuery(issueId)
  const detail = detailQuery.data ?? null
  const isLoading = detailQuery.isPending
  const loadError: 'not_found' | 'failed' | null =
    detailQuery.error instanceof ApiError && detailQuery.error.status === 404
      ? 'not_found'
      : detailQuery.isError
        ? 'failed'
        : null

  const patchMutation = useContributionPatchMutation(issueId)
  const addStepMutation = useAddStepMutation(issueId)
  const updateStepMutation = useUpdateStepMutation(issueId)
  const deleteStepMutation = useDeleteStepMutation(issueId)
  const reorderMutation = useReorderStepsMutation(issueId)
  const regenerateMutation = useRegeneratePlanMutation(issueId)

  const [notes, setNotes] = useState('')
  const [notesState, setNotesState] = useState<SaveState>('idle')
  const notesTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const notesValueRef = useRef('')
  const seededFor = useRef<string | null>(null)

  const [newStep, setNewStep] = useState('')
  const [stepError, setStepError] = useState(false)
  const [prDraft, setPrDraft] = useState('')
  const [prError, setPrError] = useState<string | null>(null)
  const [statusError, setStatusError] = useState(false)

  const [editingStep, setEditingStep] = useState<string | null>(null)
  const [stepDraft, setStepDraft] = useState('')
  const [confirmRegenerate, setConfirmRegenerate] = useState(false)
  const [planError, setPlanError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Seed the draft fields once per issue. Later cache updates (a status change,
  // a new step) must not overwrite what the user is typing.
  const notesDraft = detail?.contribution.notes ?? ''
  const prDraftValue = detail?.contribution.pullRequestUrl ?? ''
  useEffect(() => {
    if (detail === null) return
    if (seededFor.current === detail.contribution.issue.id) return
    seededFor.current = detail.contribution.issue.id
    setNotes(notesDraft)
    notesValueRef.current = notesDraft
    setPrDraft(prDraftValue)
  }, [detail, notesDraft, prDraftValue])

  const saveNotes = useCallback(
    (value: string) => {
      setNotesState('saving')
      patchMutation.mutate(
        { notes: value.length === 0 ? null : value },
        {
          onSuccess: () => setNotesState('saved'),
          onError: () => setNotesState('error'),
        },
      )
    },
    [patchMutation],
  )

  function handleNotesChange(value: string) {
    setNotes(value)
    notesValueRef.current = value
    setNotesState('saving')
    if (notesTimer.current !== null) clearTimeout(notesTimer.current)
    notesTimer.current = setTimeout(() => {
      void saveNotes(value)
    }, 700)
  }

  useEffect(() => {
    return () => {
      if (notesTimer.current !== null) clearTimeout(notesTimer.current)
      if (copyTimer.current !== null) clearTimeout(copyTimer.current)
    }
  }, [])

  async function copyPlan() {
    const plan = detail?.plan
    if (!plan) return
    const text = [plan.summary, '', ...(detail?.steps ?? []).map((step, index) => `${index + 1}. ${step.title}`)].join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      if (copyTimer.current !== null) clearTimeout(copyTimer.current)
      copyTimer.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  async function handleStatus(next: ContributionStatus) {
    setStatusError(false)
    try {
      await patchMutation.mutateAsync({ status: next })
      void detailQuery.refetch()
    } catch {
      setStatusError(true)
    }
  }

  async function handlePrSave(event: React.FormEvent) {
    event.preventDefault()
    setPrError(null)
    try {
      const result = await patchMutation.mutateAsync({
        pullRequestUrl: prDraft.trim() === '' ? null : prDraft.trim(),
      })
      setPrDraft(result.contribution.pullRequestUrl ?? '')
      void detailQuery.refetch()
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) {
        setPrError('Enter a GitHub pull request URL from this repository.')
      } else {
        setPrError('The pull request could not be saved. Try again.')
      }
    }
  }

  const toggleStep = useCallback(
    (step: ContributionStep) => {
      setStepError(false)
      updateStepMutation.mutate(
        { stepId: step.id, completed: !step.completed },
        { onError: () => setStepError(true) },
      )
    },
    [updateStepMutation],
  )

  async function addStep(event: React.FormEvent) {
    event.preventDefault()
    const title = newStep.trim()
    if (title.length === 0) return
    setStepError(false)
    try {
      await addStepMutation.mutateAsync(title)
      setNewStep('')
      void detailQuery.refetch()
    } catch {
      setStepError(true)
    }
  }

  async function removeStep(step: ContributionStep) {
    setStepError(false)
    try {
      await deleteStepMutation.mutateAsync(step.id)
      void detailQuery.refetch()
    } catch {
      setStepError(true)
    }
  }

  const moveStep = useCallback(
    (index: number, direction: -1 | 1) => {
      const steps = detail?.steps ?? []
      const target = index + direction
      if (target < 0 || target >= steps.length) return
      const next = [...steps]
      const moved = next.splice(index, 1)[0]
      if (moved === undefined) return
      next.splice(target, 0, moved)
      setStepError(false)
      reorderMutation.mutate(next.map((step) => step.id), {
        onError: () => setStepError(true),
      })
    },
    [detail, reorderMutation],
  )

  async function renameStep(step: ContributionStep) {
    const title = stepDraft.trim()
    if (title.length === 0 || title === step.title) {
      setEditingStep(null)
      return
    }
    setStepError(false)
    try {
      await updateStepMutation.mutateAsync({ stepId: step.id, title })
      setEditingStep(null)
    } catch {
      setStepError(true)
    }
  }

  const regenerating = regenerateMutation.isPending

  const regenerate = useCallback(
    (confirm: boolean) => {
      setPlanError(null)
      regenerateMutation.mutate(confirm, {
        onSuccess: () => setConfirmRegenerate(false),
        onError: (error) => {
          if (error instanceof ApiError && error.status === 409) {
            setConfirmRegenerate(true)
            return
          }
          setPlanError('The plan could not be regenerated. Please try again.')
        },
      })
    },
    [regenerateMutation],
  )

  const progress = useMemo(() => {
    const steps = detail?.steps ?? []
    const done = steps.filter((step) => step.completed).length
    return { done, total: steps.length, percent: steps.length === 0 ? 0 : Math.round((done / steps.length) * 100) }
  }, [detail])

  if (isLoading) {
    return (
      <AppLayout section="My contributions">
        <div className="loading-state" role="status">
          <span className="loading-mark" aria-hidden="true" />
          <p>Opening your contribution…</p>
        </div>
      </AppLayout>
    )
  }

  if (loadError !== null || detail === null) {
    return (
      <AppLayout section="My contributions">
        <div className="empty-state" role="alert">
          <span className="empty-icon" aria-hidden="true">!</span>
          <h2>{loadError === 'not_found' ? 'That contribution is not in your tracker.' : 'This contribution could not load.'}</h2>
          <p>
            {loadError === 'not_found'
              ? 'It may have been removed. Start it again from your saved issues.'
              : 'Check your connection and try again.'}
          </p>
          <Link to="/contributions" className="empty-state-action no-underline">Back to My contributions</Link>
        </div>
      </AppLayout>
    )
  }

  const { contribution, steps, events } = detail
  const { issue } = contribution

  return (
    <AppLayout section="My contributions">
      <nav className="workspace-crumbs" aria-label="Breadcrumb">
        <Link to="/contributions" className="workspace-back">← My contributions</Link>
      </nav>

      <section className="saved-intro workspace-intro">
        <div>
          <p className="overline">{issue.repoFullName}</p>
          <h1>{issue.title}</h1>
          <div className="match-badges workspace-badges">
            <span className="tag tag-language">{issue.language}</span>
            {issue.badges.map((badge) => <Badge key={badge} type={badge} />)}
            <span className="tag">{issue.commentCount} comments</span>
            <span className="tag">{issue.assigned ? 'Assigned' : 'Unassigned'}</span>
          </div>

          <p className="workspace-meta">
            <span className={`workspace-status-pill is-${contribution.status}`}>
              {STATUS_LABELS[contribution.status]}
            </span>
            <span>{progress.total === 0 ? 'No checklist steps' : `${progress.done} of ${progress.total} steps done`}</span>
            <span aria-hidden="true">·</span>
            <span>Updated {formatDay(contribution.updatedAt)}</span>
            <a
              className="workspace-meta-link"
              href={issue.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open on GitHub <span aria-hidden="true">↗</span>
            </a>
          </p>
        </div>
      </section>

      {statusError && (
        <div role="alert" className="alert-banner">That status change could not be saved.</div>
      )}

      <div className="workspace-grid">
        <div className="workspace-main">
          <section className="workspace-card" aria-labelledby="plan-heading">
            <header className="workspace-card-head">
              <h2 id="plan-heading">Plan</h2>
              <span className="workspace-plan-meta">
                {detail.plan !== null
                  ? `${planSourceLabel(detail.plan.source)}${detail.plan.generatedAt !== null ? ` · ${formatDay(detail.plan.generatedAt)}` : ''}`
                  : 'Not generated'}
              </span>
            </header>

            {detail.plan !== null ? (
              <p className="workspace-plan-summary">{detail.plan.summary}</p>
            ) : (
              <p className="workspace-empty">
                No plan has been generated for this issue yet. Generate one for a first-steps draft.
              </p>
            )}

            {planError !== null && <p role="alert" className="workspace-error">{planError}</p>}

            <div className="workspace-plan-actions">
              <Button
                className="small-action"
                disabled={regenerating}
                onClick={() => regenerate(false)}
              >
                {regenerating ? 'Regenerating…' : 'Regenerate plan'}
              </Button>
              {detail.plan !== null && (
                <Button className="small-action copy-plan" onClick={() => void copyPlan()}>
                  {copied ? 'Copied' : 'Copy plan'}
                </Button>
              )}
            </div>

            <AlertDialog
              open={confirmRegenerate}
              onOpenChange={(open, details) => {
                setConfirmRegenerate(open)
                if (!open && details.returnValue === 'confirm') void regenerate(true)
              }}
            >
              <AlertDialogBackdrop />
              <AlertDialogContent>
                <AlertDialogTitle>Regenerate this plan?</AlertDialogTitle>
                <AlertDialogDescription>
                  Regenerating replaces the plan steps you have edited. Steps you added yourself are kept.
                </AlertDialogDescription>
                <div className="workspace-confirm-actions">
                  <AlertDialogClose className="small-action" render={<Button />}>
                    Cancel
                  </AlertDialogClose>
                  <AlertDialogClose
                    value="confirm"
                    className="small-action primary"
                    render={<Button />}
                  >
                    Replace plan
                  </AlertDialogClose>
                </div>
              </AlertDialogContent>
            </AlertDialog>
          </section>

          <section className="workspace-card" aria-labelledby="checklist-heading">
            <header className="workspace-card-head">
              <h2 id="checklist-heading">Checklist</h2>
              <span className="workspace-progress-text">
                {progress.done} of {progress.total} complete
              </span>
            </header>

            <Progress
              className="workspace-progress"
              value={progress.percent}
              aria-label="Checklist progress"
            >
              <ProgressTrack>
                <ProgressIndicator />
              </ProgressTrack>
            </Progress>

            {stepError && (
              <p role="alert" className="workspace-error">That checklist change could not be saved.</p>
            )}

            {steps.length === 0 ? (
              <p className="workspace-empty">No steps yet. Add the first thing you need to do.</p>
            ) : (
              <ul className="workspace-steps">
                {steps.map((step, index) => (
                  <li className={`workspace-step${step.completed ? ' is-done' : ''}`} key={step.id}>
                    {editingStep === step.id ? (
                      <form
                        className="workspace-step-edit"
                        onSubmit={(event) => {
                          event.preventDefault()
                          void renameStep(step)
                        }}
                      >
                        <label className="sr-only" htmlFor={`edit-step-${step.id}`}>Edit step</label>
                        <Input
                          id={`edit-step-${step.id}`}
                          className="contribution-pr-input"
                          value={stepDraft}
                          maxLength={300}
                          onValueChange={setStepDraft}
                        />
                        <Button type="submit" className="small-action primary">Save</Button>
                        <Button className="small-action" onClick={() => setEditingStep(null)}>
                          Cancel
                        </Button>
                      </form>
                    ) : (
                      <>
                        <label className="workspace-step-label">
                          <Checkbox
                            className="workspace-step-checkbox"
                            checked={step.completed}
                            onCheckedChange={() => void toggleStep(step)}
                          >
                            <CheckboxIndicator />
                          </Checkbox>
                          <span>{step.title}</span>
                        </label>
                        <span className="workspace-step-actions">
                          <Button
                            className="workspace-step-icon"
                            aria-label={`Move up: ${step.title}`}
                            disabled={index === 0}
                            onClick={() => moveStep(index, -1)}
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="m6 14 6-6 6 6" />
                            </svg>
                          </Button>
                          <Button
                            className="workspace-step-icon"
                            aria-label={`Move down: ${step.title}`}
                            disabled={index === steps.length - 1}
                            onClick={() => moveStep(index, 1)}
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="m6 10 6 6 6-6" />
                            </svg>
                          </Button>
                          <Button
                            className="workspace-step-icon"
                            aria-label={`Edit step: ${step.title}`}
                            onClick={() => {
                              setEditingStep(step.id)
                              setStepDraft(step.title)
                            }}
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M4 20h4l10-10a2.5 2.5 0 0 0-3.5-3.5L4.5 16.5 4 20Z" />
                            </svg>
                          </Button>
                          <Button
                            className="workspace-step-icon is-danger"
                            aria-label={`Remove step: ${step.title}`}
                            onClick={() => void removeStep(step)}
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                              <path d="m6 6 12 12M18 6 6 18" />
                            </svg>
                          </Button>
                        </span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <form className="workspace-add-step" onSubmit={addStep}>
              <label className="sr-only" htmlFor="new-step">New checklist step</label>
              <Input
                id="new-step"
                className="contribution-pr-input"
                placeholder="Add a step…"
                value={newStep}
                maxLength={300}
                onValueChange={setNewStep}
              />
              <Button type="submit" className="small-action primary">Add</Button>
            </form>
          </section>

          <section className="workspace-card" aria-labelledby="notes-heading">
            <header className="workspace-card-head">
              <h2 id="notes-heading">Personal notes</h2>
              <span className={`workspace-save-state is-${notesState}`} aria-live="polite">
                {notesState === 'saving' && 'Saving…'}
                {notesState === 'saved' && 'Saved'}
                {notesState === 'error' && 'Not saved'}
              </span>
            </header>
            <Field>
              <FieldLabel className="sr-only">Private notes</FieldLabel>
              <Textarea
                className="workspace-notes"
                rows={5}
                placeholder="Where you left off, questions for maintainers, links…"
                value={notes}
                onValueChange={handleNotesChange}
              />
            </Field>
            {notesState === 'error' && (
              <Button
                className="small-action"
                onClick={() => saveNotes(notesValueRef.current)}
              >
                Retry saving notes
              </Button>
            )}
          </section>
        </div>

        <aside className="workspace-side">
          <section className="workspace-card">
            <header className="workspace-card-head"><h2>Status</h2></header>
            <Field>
              <FieldLabel className="sr-only">Contribution status</FieldLabel>
              <Select
                items={STATUS_ORDER.map((status) => ({
                  value: status,
                  label: STATUS_LABELS[status],
                }))}
                value={contribution.status}
                onValueChange={(next) => {
                  if (typeof next === 'string') void handleStatus(next as ContributionStatus)
                }}
              >
                <SelectTrigger className="status-select" aria-label="Contribution status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent />
              </Select>
            </Field>

            <form className="workspace-pr" onSubmit={handlePrSave}>
              <span className="contribution-status-label">Pull request</span>
              <Input
                className="contribution-pr-input"
                type="url"
                aria-label="Pull request URL"
                placeholder="https://github.com/owner/repo/pull/123"
                value={prDraft}
                onValueChange={setPrDraft}
              />
              <Button type="submit" className="small-action">Save PR link</Button>
              {prError !== null && <p role="alert" className="workspace-error">{prError}</p>}
              {contribution.pullRequestUrl !== null && prError === null && (
                <a
                  className="contribution-pr-link"
                  href={contribution.pullRequestUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open pull request <span aria-hidden="true">↗</span>
                </a>
              )}
            </form>

          </section>

          <section className="workspace-card">
            <header className="workspace-card-head">
              <h2>Activity</h2>
            </header>
            {events.length === 0 ? (
              <p className="workspace-empty">No activity recorded yet.</p>
            ) : (
              <ol className="workspace-events">
                {events.slice(0, 6).map((event) => (
                  <li key={event.id}>
                    <span className="workspace-event-type">{EVENT_LABELS[event.eventType] ?? event.eventType}</span>
                    <span className="workspace-event-detail">{formatEvent(event)}</span>
                    <time className="workspace-event-time">{formatDay(event.createdAt)}</time>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </div>
    </AppLayout>
  )
}
