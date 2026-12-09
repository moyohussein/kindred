
import { describe, it, expect, vi, beforeEach } from "vitest"
import { searchIssues, RateLimitError } from "../src/worker/lib/github"

const respond = (status: number, headers: Record<string, string>, body: unknown = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: new Headers(headers),
  json: () => Promise.resolve(body),
})

describe("searchIssues rate limiting", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("throws RateLimitError for the primary limit (remaining 0)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      respond(403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 30) }),
    ))
    await expect(searchIssues("TypeScript", 1, "t")).rejects.toBeInstanceOf(RateLimitError)
  })

  it("throws RateLimitError for the secondary limit (403 with retry-after)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(403, { "retry-after": "45" })))
    await expect(searchIssues("TypeScript", 1, "t")).rejects.toMatchObject({ retryAfter: 45 })
  })

  it("throws RateLimitError for 429 without rate-limit headers", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(429, {})))
    await expect(searchIssues("Makefile", 1, "t")).rejects.toBeInstanceOf(RateLimitError)
  })

  it("still reports a non-rate-limit failure as a plain error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(500, {})))
    await expect(searchIssues("TypeScript", 1, "t")).rejects.toThrow("500")
  })
})

