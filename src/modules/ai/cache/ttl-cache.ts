interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const globalForAICache = globalThis as unknown as {
  __qdineAICache?: Map<string, CacheEntry<unknown>>;
};

function getStore(): Map<string, CacheEntry<unknown>> {
  if (!globalForAICache.__qdineAICache) {
    globalForAICache.__qdineAICache = new Map<string, CacheEntry<unknown>>();
  }
  return globalForAICache.__qdineAICache;
}

/**
 * Lightweight in-memory TTL cache backed by `globalThis` so cached entries
 * survive Next.js hot reloads and avoid repeated DB queries across requests.
 */
export async function getOrSetCache<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<T> {
  const store = getStore();
  const now = Date.now();
  const existing = store.get(key) as CacheEntry<T> | undefined;
  if (existing && existing.expiresAt > now) {
    return existing.value;
  }

  const value = await loader();
  store.set(key, { value, expiresAt: now + ttlMs });
  return value;
}

export function invalidateCache(key: string): void {
  getStore().delete(key);
}

