import { Link } from 'react-router-dom'
import { Avatar, AvatarFallback, AvatarImage } from '@ui-sdk/react/avatar'
import { AppLayout } from '../components/AppLayout'
import { useAuth } from '../hooks/useAuth'

export function Profile() {
  const { user, isLoading } = useAuth()

  if (isLoading) {
    return (
      <AppLayout section="Profile">
        <div className="loading-state" role="status">
          <span className="loading-mark" aria-hidden="true" />
          <p>Loading your profile…</p>
        </div>
      </AppLayout>
    )
  }

  if (user === null) {
    return (
      <AppLayout section="Profile">
        <div className="empty-state" role="alert">
          <span className="empty-icon" aria-hidden="true">!</span>
          <h2>Your profile could not load.</h2>
          <p>Sign in again to read your GitHub profile.</p>
          <Link to="/" className="empty-state-action no-underline">Back to the landing page</Link>
        </div>
      </AppLayout>
    )
  }

  const languages = user.languages.slice(0, 5)
  const maxWeight = Math.max(1, ...languages.map((language) => language.weight))
  const stats = user.stats
  const account = user.account
  const memberSince = account?.memberSince
    ? new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(account.memberSince))
    : null

  const identityMeta = [
    memberSince === null ? null : `On GitHub since ${memberSince}`,
    account === undefined || account === null ? null : `${account.publicRepos.toLocaleString()} public repositories`,
    account === undefined || account === null ? null : `${account.followers.toLocaleString()} followers`,
  ].filter((item): item is string => item !== null)

  return (
    <AppLayout section="Profile">
      <header className="profile-header">
        <Avatar>
          <AvatarImage src={user.avatarUrl} alt="" />
          <AvatarFallback>
            <span aria-hidden="true">{user.login.slice(0, 2).toUpperCase()}</span>
          </AvatarFallback>
        </Avatar>

        <div className="profile-header-body">
          <p className="overline">YOUR PROFILE</p>
          <h1 className="profile-account-name">{user.login}</h1>
          {identityMeta.length > 0 && (
            <p className="profile-header-meta">{identityMeta.join(' · ')}</p>
          )}
        </div>

        <a
          className="profile-header-link"
          href={`https://github.com/${user.login}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open on GitHub <span aria-hidden="true">↗</span>
        </a>
      </header>

      <div className="profile-layout">
        <div className="profile-column">
          <section className="workspace-card" aria-labelledby="languages-heading">
            <header className="workspace-card-head">
              <h2 id="languages-heading">What Kindred matches on</h2>
              <span className="workspace-progress-text">Top languages</span>
            </header>

            {languages.length === 0 ? (
              <p className="workspace-empty">
                No public repository languages are available right now. This also happens when GitHub cannot be reached.
              </p>
            ) : (
              <ul className="profile-languages">
                {languages.map((language) => (
                  <li key={language.name}>
                    <span className="profile-language-name">{language.name}</span>
                    <span className="profile-language-track" aria-hidden="true">
                      <span style={{ width: `${Math.max(6, (language.weight / maxWeight) * 100)}%` }} />
                    </span>
                    <span className="profile-language-value">
                      {Math.round((language.weight / maxWeight) * 100)}%
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <p className="profile-note">
              Read from your public repositories, newest push first. Repositories pushed in the last 90 days count double,
              so the bars are relative to each other rather than to your total code. Cached for an hour.
            </p>
          </section>

          <section className="workspace-card" aria-labelledby="activity-heading">
            <header className="workspace-card-head">
              <h2 id="activity-heading">Your activity</h2>
              <Link to="/contributions" className="profile-card-link">My contributions →</Link>
            </header>

            {stats === undefined ? (
              <p className="workspace-empty">Activity could not be loaded right now.</p>
            ) : (
              <>
                <dl className="profile-stats-grid">
                  <div>
                    <dt>Saved</dt>
                    <dd>{stats.saved}</dd>
                  </div>
                  <div>
                    <dt>Tracked</dt>
                    <dd>{stats.tracked}</dd>
                  </div>
                  <div>
                    <dt>In progress</dt>
                    <dd>{stats.inProgress}</dd>
                  </div>
                  <div>
                    <dt>Merged</dt>
                    <dd>{stats.merged}</dd>
                  </div>
                  <div>
                    <dt>Skipped</dt>
                    <dd>{stats.skipped}</dd>
                  </div>
                </dl>
                <p className="profile-note">
                  Counted in Kindred only. Merged means you marked the contribution as merged; Kindred does not read your
                  pull requests.
                </p>
              </>
            )}
          </section>
        </div>

        <aside className="profile-column profile-column-aside">
          <section className="workspace-card" aria-labelledby="account-heading">
            <header className="workspace-card-head">
              <h2 id="account-heading">Account &amp; access</h2>
            </header>

            <dl className="profile-facts">
              <div>
                <dt>Access requested</dt>
                <dd><code>read:user</code> at sign-in</dd>
              </div>
              <div>
                <dt>Public repository verification</dt>
                <dd><code>public_repo</code> and <code>read:org</code>, requested when registering a project</dd>
              </div>
              <div>
                <dt>Organization Projects</dt>
                <dd><code>read:org</code>, reads organization membership for repository verification and board discovery</dd>
              </div>
              <div>
                <dt>GitHub Projects V2</dt>
                <dd><code>project</code>, reads and updates connected boards</dd>
              </div>
              {memberSince !== null && (
                <div>
                  <dt>On GitHub since</dt>
                  <dd>{memberSince}</dd>
                </div>
              )}
              {account && (
                <>
                  <div>
                    <dt>Public repositories</dt>
                    <dd>{account.publicRepos.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt>Followers</dt>
                    <dd>{account.followers.toLocaleString()}</dd>
                  </div>
                </>
              )}
            </dl>

            <p className="profile-note">
              Basic sign-in only reads your GitHub profile. Repository registration requests public_repo and read:org. GitHub Projects V2 linking additionally requests project. GitHub defines public_repo and project as read/write permissions, while read:org reads organization membership. Kindred reads repository metadata and issues, and only updates linked board items after you request an action. It does not edit source files or open pull requests. A GitHub App is the planned route to narrower permissions.
            </p>
          </section>

          <section className="workspace-card" aria-labelledby="matching-heading">
            <header className="workspace-card-head">
              <h2 id="matching-heading">How issues are ranked</h2>
            </header>
            <ul className="profile-rules">
              <li><span>Language fit</span> weighs your top languages against the issue&apos;s repository language.</li>
              <li><span>Labels</span> favour <code>good first issue</code> and <code>help wanted</code>.</li>
              <li><span>Activity</span> favours issues updated in the last 30 days.</li>
              <li><span>Availability</span> favours unassigned issues with fewer comments.</li>
            </ul>
            <Link to="/swipe" className="profile-card-link">Review recommendations →</Link>
          </section>
        </aside>
      </div>
    </AppLayout>
  )
}
