import type { SessionData } from '../../shared/types'

const SESSION_PREFIX = 'session:'

export function generateId(bytes = 32): string {
  const arr = new Uint8Array(bytes)
  crypto.getRandomValues(arr)
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('')
}

async function importKey(secret: string): Promise<CryptoKey> {
  const enc = new TextEncoder()
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}

function base64urlEncode(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let str = ''
  for (const b of bytes) str += String.fromCharCode(b)
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}

function base64urlDecode(str: string): Uint8Array {
  const padded = str
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(str.length + ((4 - (str.length % 4)) % 4), '=')
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export async function signCookie(sessionId: string, secret: string): Promise<string> {
  const key = await importKey(secret)
  const enc = new TextEncoder()
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(sessionId))
  return `${sessionId}.${base64urlEncode(sig)}`
}

export async function verifyCookie(cookie: string, secret: string): Promise<string | null> {
  const dotIndex = cookie.lastIndexOf('.')
  if (dotIndex === -1) return null
  const sessionId = cookie.slice(0, dotIndex)
  const sigB64 = cookie.slice(dotIndex + 1)
  if (!sessionId || !sigB64) return null

  try {
    const key = await importKey(secret)
    const enc = new TextEncoder()
    const sigBytes = base64urlDecode(sigB64)
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes.buffer as ArrayBuffer, enc.encode(sessionId))
    return valid ? sessionId : null
  } catch {
    return null
  }
}

export async function getSession(sessionId: string, kv: KVNamespace): Promise<SessionData | null> {
  const data = await kv.get<SessionData>(`${SESSION_PREFIX}${sessionId}`, 'json')
  return data
}

export async function setSession(
  sessionId: string,
  data: SessionData,
  kv: KVNamespace,
): Promise<void> {
  await kv.put(`${SESSION_PREFIX}${sessionId}`, JSON.stringify(data), { expirationTtl: 604800 })
}

export async function deleteSession(sessionId: string, kv: KVNamespace): Promise<void> {
  await kv.delete(`${SESSION_PREFIX}${sessionId}`)
}
