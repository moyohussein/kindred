import type {
  GitHubProjectBoard,
  GitHubProjectBoardDetail,
  GitHubProjectBoardItem,
  ProjectIssue,
  ProjectRepositoryVerification,
} from '../../shared/types'

const GH_API = 'https://api.github.com'
const GH_GRAPHQL = `${GH_API}/graphql`
const HEADERS = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'kindred/1.0',
}

export class GitHubProjectError extends Error {
  readonly status: number
  constructor(message: string, status = 502) {
    super(message)
    this.name = 'GitHubProjectError'
    this.status = status
  }
}

interface GraphQLError {
  message?: string
}

interface GraphQLResponse<T> {
  data?: T
  errors?: GraphQLError[]
}

async function graphql<T>(token: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch(GH_GRAPHQL, {
    method: 'POST',
    headers: { ...HEADERS, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })

  const payload = await response.json().catch(() => null) as GraphQLResponse<T> | null
  if (response.status === 401) throw new GitHubProjectError('GitHub authorization expired. Sign in again.', 401)
  if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
    throw new GitHubProjectError('GitHub is limiting requests. Please try again shortly.', 429)
  }
  if (!response.ok) throw new GitHubProjectError(`GitHub returned ${response.status}.`, response.status)
  if (payload?.errors?.length) {
    const message = payload.errors.map((error) => error.message ?? 'GitHub GraphQL request failed').join('; ')
    const permissionError = /resource not accessible|insufficient|scope|permission/i.test(message)
    throw new GitHubProjectError(
      permissionError
        ? 'GitHub access is missing for this action. Reconnect Kindred with the additional GitHub permissions.'
        : message,
      permissionError ? 403 : 502,
    )
  }
  if (!payload?.data) throw new GitHubProjectError('GitHub returned an empty response.')
  return payload.data
}

interface RepositoryQueryData {
  repository: null | {
    id: string
    name: string
    nameWithOwner: string
    url: string
    description: string | null
    isArchived: boolean
    isPrivate: boolean
    defaultBranchRef: { name: string } | null
    primaryLanguage: { name: string } | null
    licenseInfo: { spdxId: string | null } | null
    stargazerCount: number
    forkCount: number
    openIssues: { totalCount: number }
    repositoryTopics: { nodes: Array<{ topic: { name: string } }> }
    owner: { login: string; avatarUrl: string }
    viewerPermission: 'ADMIN' | 'MAINTAIN' | 'WRITE' | 'TRIAGE' | 'READ' | null
  }
}

/**
 * Accepts what people actually paste: `owner/repo`, a github.com URL with a
 * trailing slash, a query string or fragment, or a `.git` clone URL.
 */
export function parseRepositoryInput(input: string): { owner: string; name: string } | null {
  const trimmed = input.trim()
  if (trimmed.length === 0) return null

  let path = trimmed
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed)
      if (!/(^|\.)github\.com$/i.test(url.hostname)) return null
      path = url.pathname
    } catch {
      return null
    }
  } else if (/^(www\.)?github\.com\//i.test(trimmed)) {
    path = trimmed.replace(/^(www\.)?github\.com\//i, '')
  }

  const parts = path
    .replace(/\?.*$/, '')
    .replace(/#.*$/, '')
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean)
  if (parts.length !== 2) return null

  const [rawOwner, rawName] = parts
  if (rawOwner === undefined || rawName === undefined) return null
  const owner = rawOwner
  const name = rawName.replace(/\.git$/i, '')
  if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(owner) || !/^[a-zA-Z0-9_.-]{1,100}$/.test(name)) return null
  return { owner, name }
}

export async function verifyProjectRepository(
  token: string,
  fullName: string,
): Promise<ProjectRepositoryVerification> {
  const parsed = parseRepositoryInput(fullName)
  if (!parsed) {
    throw new GitHubProjectError('Enter a valid GitHub repository URL or owner/repository name.', 400)
  }

  const data = await graphql<RepositoryQueryData>(token, `
    query KindredRepository($owner: String!, $name: String!) {
      repository(owner: $owner, name: $name) {
        id
        name
        nameWithOwner
        url
        description
        isArchived
        isPrivate
        defaultBranchRef { name }
        primaryLanguage { name }
        licenseInfo { spdxId }
        stargazerCount
        forkCount
        openIssues: issues(states: OPEN, first: 1) { totalCount }
        repositoryTopics(first: 20) { nodes { topic { name } } }
        owner { login avatarUrl }
        viewerPermission
      }
    }
  `, { owner: parsed.owner, name: parsed.name })

  const repo = data.repository
  if (!repo) throw new GitHubProjectError('We could not find that repository. Check the URL and try again.', 404)
  if (repo.isPrivate) throw new GitHubProjectError('Kindred project listings currently support public repositories.', 400)
  if (repo.isArchived) throw new GitHubProjectError('Archived repositories cannot be registered as active projects.', 400)
  const permission = repo.viewerPermission
  if (permission !== 'ADMIN' && permission !== 'MAINTAIN' && permission !== 'WRITE') {
    throw new GitHubProjectError('Your GitHub account does not have write, maintain or admin access to this repository. Ask a maintainer to register it.', 403)
  }

  return {
    id: repo.id,
    nodeId: repo.id,
    name: repo.name,
    fullName: repo.nameWithOwner,
    url: repo.url,
    description: repo.description,
    defaultBranch: repo.defaultBranchRef?.name ?? 'main',
    language: repo.primaryLanguage?.name ?? null,
    licenseSpdx: repo.licenseInfo?.spdxId ?? null,
    stars: repo.stargazerCount,
    forks: repo.forkCount,
    openIssues: repo.openIssues.totalCount,
    topics: repo.repositoryTopics.nodes.map((item) => item.topic.name),
    ownerLogin: repo.owner.login,
    ownerAvatarUrl: repo.owner.avatarUrl,
    permission,
    isArchived: repo.isArchived,
    isPrivate: repo.isPrivate,
  }
}

interface IssueListItem {
  node_id: string
  number: number
  title: string
  html_url: string
  state: 'open' | 'closed'
  body: string | null
  labels: Array<{ name?: string }>
  comments: number
  updated_at: string
  pull_request?: { url: string }
}

function excerpt(text: string | null): string {
  return (text ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[>*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260)
}

export async function getRepositoryIssues(
  token: string,
  fullName: string,
): Promise<ProjectIssue[]> {
  const headers = token.length > 0 ? { ...HEADERS, Authorization: `Bearer ${token}` } : HEADERS
  const response = await fetch(
    `${GH_API}/repos/${fullName.split('/').map(encodeURIComponent).join('/')}/issues?state=open&per_page=100&sort=updated&direction=desc`,
    { headers },
  )
  if (response.status === 401) throw new GitHubProjectError('GitHub authorization expired. Sign in again.', 401)
  if (response.status === 403 || response.status === 429) {
    throw new GitHubProjectError('GitHub is limiting requests. Please try again shortly.', 429)
  }
  if (!response.ok) throw new GitHubProjectError(`Could not load repository issues (${response.status}).`, 502)
  const rows = await response.json() as IssueListItem[]
  return rows
    .filter((row) => !row.pull_request)
    .map((row) => ({
      id: row.node_id,
      number: row.number,
      title: row.title,
      url: row.html_url,
      state: row.state.toUpperCase() as 'OPEN' | 'CLOSED',
      bodyExcerpt: excerpt(row.body),
      labels: row.labels.map((label) => label.name ?? '').filter(Boolean),
      comments: row.comments,
      updatedAt: row.updated_at,
      isPullRequest: false,
    }))
}

interface BoardNode {
  id: string
  title: string
  number: number
  url: string
  shortDescription: string | null
  public: boolean
  closed: boolean
  viewerCanUpdate: boolean
  owner: { login: string }
}

interface ProjectsListData {
  viewer: {
    login: string
    projectsV2: { nodes: BoardNode[] }
    organizations: { nodes: Array<{ login: string; projectsV2: { nodes: BoardNode[] } }> }
  }
}

function toBoard(node: BoardNode, ownerLogin?: string): GitHubProjectBoard {
  return {
    id: node.id,
    title: node.title,
    number: node.number,
    url: node.url,
    shortDescription: node.shortDescription,
    ownerLogin: ownerLogin ?? node.owner.login,
    isPublic: node.public,
    isClosed: node.closed,
    canUpdate: node.viewerCanUpdate,
  }
}

export async function listGitHubProjectBoards(token: string): Promise<GitHubProjectBoard[]> {
  const data = await graphql<ProjectsListData>(token, `
    query KindredProjectBoards {
      viewer {
        login
        projectsV2(first: 50, minPermissionLevel: WRITE, orderBy: { field: UPDATED_AT, direction: DESC }) {
          nodes { id title number url shortDescription public closed viewerCanUpdate owner { ... on User { login } ... on Organization { login } } }
        }
        organizations(first: 50) {
          nodes {
            login
            projectsV2(first: 50, minPermissionLevel: WRITE, orderBy: { field: UPDATED_AT, direction: DESC }) {
              nodes { id title number url shortDescription public closed viewerCanUpdate owner { ... on User { login } ... on Organization { login } } }
            }
          }
        }
      }
    }
  `)

  const own = data.viewer.projectsV2.nodes.map((node) => toBoard(node, data.viewer.login))
  const organizations = data.viewer.organizations.nodes.flatMap((organization) =>
    organization.projectsV2.nodes.map((node) => toBoard(node, organization.login)),
  )
  const unique = new Map<string, GitHubProjectBoard>()
  for (const board of [...own, ...organizations]) unique.set(board.id, board)
  return [...unique.values()].filter((board) => !board.isClosed && board.canUpdate)
}

interface BoardDetailData {
  node: null | {
    __typename: string
    id: string
    title: string
    url: string
    fields: { nodes: Array<{
      __typename: string
      id: string
      name: string
      options?: Array<{ id: string; name: string }>
    }> }
    items: { nodes: Array<{
      id: string
      content: null | {
        __typename: string
        title?: string
        body?: string | null
        url?: string
        number?: number
        state?: string
        repository?: { nameWithOwner: string }
      }
      fieldValues: { nodes: Array<{
        __typename: string
        name?: string
        field?: { name: string }
      }> }
    }> }
  }
}

export async function getGitHubProjectBoard(
  token: string,
  boardId: string,
): Promise<GitHubProjectBoardDetail> {
  const data = await graphql<BoardDetailData>(token, `
    query KindredProjectBoard($id: ID!) {
      node(id: $id) {
        __typename
        ... on ProjectV2 {
          id title url
          fields(first: 50) {
            nodes {
              __typename
              ... on ProjectV2Field { id name }
              ... on ProjectV2SingleSelectField { id name options { id name } }
            }
          }
          items(first: 100) {
            nodes {
              id
              content {
                __typename
                ... on Issue { title url number state repository { nameWithOwner } }
                ... on PullRequest { title url number state repository { nameWithOwner } }
                ... on DraftIssue { title body }
              }
              fieldValues(first: 30) {
                nodes {
                  __typename
                  ... on ProjectV2ItemFieldSingleSelectValue { name field { name } }
                }
              }
            }
          }
        }
      }
    }
  `, { id: boardId })

  const project = data.node
  if (!project || project.__typename !== 'ProjectV2') {
    throw new GitHubProjectError('The linked GitHub Project could not be found or is no longer accessible.', 404)
  }
  const status = project.fields.nodes.find((field) =>
    field.__typename === 'ProjectV2SingleSelectField' && field.name.toLowerCase() === 'status',
  )
  const items: GitHubProjectBoardItem[] = project.items.nodes.map((item) => {
    const content = item.content
    const statusValue = item.fieldValues.nodes.find((value) => value.field?.name.toLowerCase() === 'status')
    const contentType = content?.__typename === 'Issue' || content?.__typename === 'PullRequest' || content?.__typename === 'DraftIssue'
      ? content.__typename
      : 'Other'
    return {
      id: item.id,
      title: content?.title ?? 'Untitled item',
      url: content?.url ?? null,
      repository: content && 'repository' in content ? content.repository?.nameWithOwner ?? null : null,
      number: content && 'number' in content ? content.number ?? null : null,
      state: content && 'state' in content ? content.state ?? null : null,
      status: statusValue?.name ?? null,
      contentType,
    }
  })

  return {
    id: project.id,
    title: project.title,
    url: project.url,
    statusField: status ? {
      id: status.id,
      name: status.name,
      options: status.options ?? [],
    } : null,
    items,
  }
}

export async function addIssueToGitHubProject(
  token: string,
  projectId: string,
  contentId: string,
): Promise<string> {
  const data = await graphql<{ addProjectV2ItemById: { item: { id: string } } }>(token, `
    mutation KindredAddProjectItem($projectId: ID!, $contentId: ID!) {
      addProjectV2ItemById(input: { projectId: $projectId, contentId: $contentId }) {
        item { id }
      }
    }
  `, { projectId, contentId })
  return data.addProjectV2ItemById.item.id
}

export async function updateGitHubProjectItemStatus(
  token: string,
  projectId: string,
  itemId: string,
  fieldId: string,
  optionId: string,
): Promise<void> {
  await graphql(token, `
    mutation KindredUpdateProjectItemStatus($projectId: ID!, $itemId: ID!, $fieldId: ID!, $optionId: String!) {
      updateProjectV2ItemFieldValue(input: {
        projectId: $projectId,
        itemId: $itemId,
        fieldId: $fieldId,
        value: { singleSelectOptionId: $optionId }
      }) { projectV2Item { id } }
    }
  `, { projectId, itemId, fieldId, optionId })
}
