/**
 * Worker-only types. Everything here may touch Worker APIs, so it must never be
 * imported by web code.
 */

/**
 * A signed-in session as stored in KV. The access token stays server-side: the
 * web bundle only ever sees the non-secret profile fields.
 */
export interface SessionData {
  userId: string
  login: string
  avatarUrl: string
  accessToken: string
}

/** Bindings declared in wrangler.jsonc, in one place for every route. */
export interface Bindings {
  DB: D1Database
  SESSIONS: KVNamespace
  CACHE: KVNamespace
  AI: Ai
  ASSETS: Fetcher
  SESSION_SECRET: string
  GITHUB_CLIENT_ID: string
  GITHUB_CLIENT_SECRET: string
  /** Optional server-side GitHub token; raises the public API's search quota. */
  GITHUB_TOKEN?: string
}

export interface Variables {
  session: SessionData
}

/** The Hono environment for every authenticated route. */
export type AppEnv = { Bindings: Bindings; Variables: Variables }
