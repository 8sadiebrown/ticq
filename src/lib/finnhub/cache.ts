export type CacheState = "fresh" | "coalesced" | "stale" | "miss";

export type LoadResult<T> = { value: T | null; state: CacheState };

type Entry = { value: unknown; freshUntil: number };

/**
 * One shared TTL cache. Parallel callers for the same key share one load.
 * A failed load keeps the previous value so a 429 can fall back to it.
 */
export function createTtlCache(clock: () => number = Date.now) {
  const values = new Map<string, Entry>();
  const inflight = new Map<string, Promise<unknown>>();

  async function load<T>(key: string, ttlMs: number, loader: () => Promise<T | null>): Promise<LoadResult<T>> {
    const now = clock();
    const hit = values.get(key);
    if (hit && hit.freshUntil > now) return { value: hit.value as T, state: "fresh" };

    const pending = inflight.get(key);
    if (pending) {
      const value = (await pending) as T | null;
      if (value != null) return { value, state: "coalesced" };
      if (hit) return { value: hit.value as T, state: "stale" };
      return { value: null, state: "miss" };
    }

    const task = loader()
      .then((value) => {
        if (value != null) values.set(key, { value, freshUntil: clock() + ttlMs });
        return value;
      })
      .catch(() => null);
    inflight.set(key, task);
    try {
      const value = (await task) as T | null;
      if (value != null) return { value, state: "fresh" };
      if (hit) return { value: hit.value as T, state: "stale" };
      return { value: null, state: "miss" };
    } finally {
      if (inflight.get(key) === task) inflight.delete(key);
    }
  }

  return { load };
}

export const TTL = {
  quoteMs: 45_000,
  newsMs: 5 * 60_000,
  profileMs: 6 * 60 * 60_000,
  earningsMs: 6 * 60 * 60_000,
} as const;
