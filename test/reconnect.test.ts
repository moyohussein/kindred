import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import app from '../src/worker/index'
import { signCookie, setSession, getSession } from '../src/worker/lib/session'
import type { SessionData } from '../src/worker/types'

const SECRET = 'test-secret'
const SESSION: SessionData = {
  userId: '1',
  login: 'octocat',
  avatarUrl: 'https://example.com/a.png',
  accessToken: 'gho_token',
}

function makeKV() {
  return {
    get: vi.fn(async (key: string, type?: string) => {
      const raw = kvStore.get(key)
      if (raw === undefined) return null
      return type === 'json' ? JSON.parse(raw) : raw
    }),
    put: vi.fn(async (key: string, value: string) => {
      kvStore.set(key, value)
    }),
    delete: vi.fn(async (key: string) => {
      kvStore.delete(key)
    }),
  } as unknown as KVNamespace
}

const kvStore = new Map<string, string>()

function makeEnv(): { SESSIONS: KVNamespace; env: never } {
  kvStore.clear()
  const sessions = makeKV()
  const env = { SESSIONS: sessions, CACHE: makeKV(), SESSION_SECRET: SECRET } as never
  return { SESSIONS: sessions, env }
}

async function signedSessionCookie(kv: KVNamespace): Promise<string> {
  const sessionId = 'a'.repeat(64)
  await setSession(sessionId, SESSION, kv)
  return `__Host-session=${await signCookie(sessionId, SECRET)}`
}

describe('token-expiry reconnect flow', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        headers: new Headers(),
        json: () => Promise.resolve({}),
      }),
    )
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('answers 401 github_reconnect and deletes the session when GitHub rejects the token', async () => {
    const { SESSIONS, env } = makeEnv()
    const cookie = await signedSessionCookie(SESSIONS)

    const res = await app.request('/api/issues?lang=Go', { headers: { cookie } }, env)

    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'github_reconnect' })
    expect(res.headers.get('set-cookie')).toContain('__Host-session=')
    // The KV session is gone, so the signed cookie is dead even if replayed.
    const sessionId = cookie.split('=')[1]!.split('.')[0]!
    expect(await getSession(sessionId, SESSIONS)).toBeNull()
  })

  it('answers 502 upstream_error for a GitHub auth failure on the public API (no session to tear down)', async () => {
    const { env } = makeEnv()

    const res = await app.request('/public/issues?lang=Go', {}, env)

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'upstream_error', detail: 'network' })
  })
})
