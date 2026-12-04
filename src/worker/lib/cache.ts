export async function kvGet<T>(kv: KVNamespace, key: string): Promise<T | null> {
  return kv.get<T>(key, 'json')
}

export async function kvSet<T>(
  kv: KVNamespace,
  key: string,
  value: T,
  ttlSeconds: number,
): Promise<void> {
  await kv.put(key, JSON.stringify(value), { expirationTtl: ttlSeconds })
}

export function issueCacheKey(langs: string[], page: number): string {
  const sorted = [...langs].sort((a, b) => a.localeCompare(b))
  return `issues:${sorted.join(',')}:${page}`
}
