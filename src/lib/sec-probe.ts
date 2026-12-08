import "server-only";

import { get, run } from "./db";
import { padCik, parseTickerMap } from "./engine/sec";
import { secUserAgent } from "./sec-ua";

/**
 * Checks whether SEC EDGAR answers requests from this server, and what it says when it doesn't. Always sends the
 * declared User-Agent built from SEC_CONTACT_EMAIL; with no contact email set it sends nothing. At most one probe
 * every 5 minutes (one SEC request each), so it can't add to a rate problem. It reports only the status, the page
 * title and the caller's IP as SEC saw it; the contact email is never returned.
 */
const PROBE_KEY = "sec_probe";

export async function secProbe(target: "tickers" | "submissions" | "facts", cik: number): Promise<Record<string, unknown>> {
  const userAgent = secUserAgent();
  if (!userAgent) return { sent: false, reason: "SEC_CONTACT_EMAIL is not set" };
  const last = await get<{ value: string }>("select value from meta where key = ?", [PROBE_KEY]).catch(() => undefined);
  if (last && Date.now() - Number(last.value) < 5 * 60_000) return { sent: false, reason: "probe limited to one every 5 minutes" };
  await run("insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value", [PROBE_KEY, String(Date.now())]).catch(() => undefined);
  const url =
    target === "submissions"
      ? `https://data.sec.gov/submissions/CIK${padCik(cik)}.json`
      : target === "facts"
        ? `https://data.sec.gov/api/xbrl/companyfacts/CIK${padCik(cik)}.json`
        : "https://www.sec.gov/files/company_tickers.json";
  try {
    const response = await fetch(url, { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(20_000), cache: "no-store" });
    const text = await response.text();
    const title = /<title>([^<]*)<\/title>/i.exec(text)?.[1]?.trim() ?? null;
    const seenIp = /IP Address:\s*([0-9a-f.:]+)/i.exec(text)?.[1] ?? null;
    let companies: number | null = null;
    let name: string | null = null;
    if (response.ok) {
      try {
        const json = JSON.parse(text);
        if (target === "tickers") companies = parseTickerMap(json).length;
        else name = (json as { name?: string; entityName?: string }).name ?? (json as { entityName?: string }).entityName ?? null;
      } catch {
        // not JSON
      }
    }
    return { sent: true, target, status: response.status, bytes: text.length, title, secSawIp: seenIp, companies, name, region: process.env.VERCEL_REGION ?? null };
  } catch (error) {
    return { sent: true, target, status: 0, error: (error as Error).name };
  }
}
