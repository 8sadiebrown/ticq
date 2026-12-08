export type Attempt = { status: number; json: unknown | null; retryAfterMs?: number };

/**
 * Retry HTTP 429 with Retry-After or exponential backoff.
 * Other statuses return immediately. The token never appears in thrown errors
 * because this function does not build or return the request URL.
 */
export async function withBackoff(
  run: () => Promise<Attempt>,
  sleep: (ms: number) => Promise<void>,
  maxAttempts = 3,
  baseDelayMs = 400,
): Promise<{ status: number; json: unknown | null; attempts: number }> {
  let delay = baseDelayMs;
  let last: Attempt = { status: 0, json: null };
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      last = await run();
    } catch {
      last = { status: 0, json: null };
    }
    if (last.status !== 429) return { status: last.status, json: last.json, attempts: attempt };
    if (attempt === maxAttempts) break;
    const wait = last.retryAfterMs && last.retryAfterMs > 0 ? last.retryAfterMs : delay;
    await sleep(wait);
    delay *= 2;
  }
  return { status: 429, json: null, attempts: maxAttempts };
}

export async function finnhubGet(
  path: string,
  params: Record<string, string>,
  token: string,
  fetchImpl: typeof fetch,
  sleep: (ms: number) => Promise<void>,
): Promise<{ status: number; json: unknown | null; attempts: number }> {
  return withBackoff(async () => {
    const url = new URL(`https://finnhub.io/api/v1/${path.replace(/^\//, "")}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    url.searchParams.set("token", token);
    let response: Response;
    try {
      response = await fetchImpl(url.toString());
    } catch {
      return { status: 0, json: null };
    }
    const retryHeader = response.headers.get("retry-after");
    const retryAfter = retryHeader ? Number(retryHeader) * 1000 : undefined;
    if (!response.ok) return { status: response.status, json: null, retryAfterMs: retryAfter };
    try {
      return { status: response.status, json: await response.json(), retryAfterMs: retryAfter };
    } catch {
      return { status: response.status, json: null };
    }
  }, sleep);
}
