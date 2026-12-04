import { describe, it, expect, vi } from 'vitest'
import { generateId, signCookie, verifyCookie, getSession } from '../src/worker/lib/session'

const SECRET = 'test-secret-at-least-32-bytes-long!!'

describe('generateId', () => {
  it('returns a hex string of the correct length', () => {
    const id = generateId(32)
    expect(id).toHaveLength(64)
    expect(id).toMatch(/^[0-9a-f]+$/)
  })

  it('returns unique values', () => {
    const a = generateId()
    const b = generateId()
    expect(a).not.toBe(b)
  })
})

describe('signCookie / verifyCookie', () => {
  it('signs and verifies a cookie', async () => {
    const sessionId = generateId()
    const signed = await signCookie(sessionId, SECRET)
    const result = await verifyCookie(signed, SECRET)
    expect(result).toBe(sessionId)
  })

  it('returns null with wrong secret', async () => {
    const sessionId = generateId()
    const signed = await signCookie(sessionId, SECRET)
    const result = await verifyCookie(signed, 'wrong-secret-at-least-32-bytes!!')
    expect(result).toBeNull()
  })

  it('returns null when sessionId is tampered', async () => {
    const sessionId = generateId()
    const signed = await signCookie(sessionId, SECRET)
    const tampered = 'aaaa' + signed.slice(4)
    const result = await verifyCookie(tampered, SECRET)
    expect(result).toBeNull()
  })

  it('returns null when signature is tampered', async () => {
    const sessionId = generateId()
    const signed = await signCookie(sessionId, SECRET)
    const parts = signed.split('.')
    const tamperedSig = parts[1]!.slice(0, -4) + 'aaaa'
    const result = await verifyCookie(`${parts[0]!}.${tamperedSig}`, SECRET)
    expect(result).toBeNull()
  })

  it('returns null for a cookie with no dot', async () => {
    const result = await verifyCookie('nodothere', SECRET)
    expect(result).toBeNull()
  })
})

describe('getSession', () => {
  it('returns null for an unknown key', async () => {
    const mockKV = {
      get: vi.fn().mockResolvedValue(null),
      put: vi.fn(),
      delete: vi.fn(),
    } as unknown as KVNamespace
    const result = await getSession('nonexistent', mockKV)
    expect(result).toBeNull()
  })
})
