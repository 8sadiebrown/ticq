/**
 * Plain-English copy helpers. The app shows one short, specific line per item; anything that explains
 * the app's own plumbing (where a headline came from, what a "direct link" is, disclaimers repeated on
 * every card) is removed before it reaches the screen. Older rows saved in the database still contain
 * some of those phrases, so this also runs on stored text at render time.
 */

const BOILERPLATE: RegExp[] = [
  /Live from [^.]{1,60}\. No separate summary was published\.?/gi,
  /No separate summary was published\.?/gi,
  /This headline is live from Finnhub\.?/gi,
  /A direct link names the company\.?/gi,
  /An indirect link is a theme that can reach a holding through costs, customers, or rates\.?/gi,
  /This position is in the practice portfolio, so the dollars are simulated\.?( The size still shows how much a move like this would matter\.?)?/gi,
  /This position is in the real holdings you entered\.?( The dollar figure is an illustration of exposure, not a forecast of profit or loss\.?)?/gi,
  /Part of this position is practice money and part is a real holding you entered\.?( The dollar figure scales with the combined share count\.?)?/gi,
  /This is a possible path, not a promise and not a recommendation to buy or sell\.?/gi,
  /This is how the story can reach the business\.?( The shares can still do something else, and this is not a recommendation to trade\.?)?/gi,
  /These figures are estimates from the relationship graph and from factor betas fit to return history\.?( They are not a forecast and not advice\.?)?/gi,
  /The headline (is about|matches) [^.]{1,40}\./gi,
];

export function cleanCopy(text: string | null | undefined): string {
  if (!text) return "";
  let out = text;
  for (const pattern of BOILERPLATE) out = out.replace(pattern, " ");
  return out.replace(/\s+/g, " ").replace(/\s+([.,;:])/g, "$1").trim();
}

/** "US removes tankers from list - Reuters" → "US removes tankers from list". */
export function stripSourceSuffix(headline: string, source?: string): string {
  const names = [source, "Reuters", "Bloomberg", "CNBC", "MarketWatch", "AP", "Yahoo Finance"].filter(Boolean) as string[];
  let out = headline.trim();
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`\\s+[-–—|]\\s*${escaped}\\s*$`, "i"), "");
  }
  return out.trim();
}

/** True when two strings say the same thing (ignoring case, punctuation and a trailing source). */
export function sameText(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (value: string | null | undefined) => (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const left = norm(a);
  const right = norm(b);
  return Boolean(left) && Boolean(right) && (left === right || left.startsWith(right) || right.startsWith(left));
}

/** "2h", "35m", "3d", or "" when the time is unknown or in the future. */
export function ago(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then) || then <= 0) return "";
  const minutes = Math.round((now.getTime() - then) / 60000);
  if (minutes < 0) return "";
  if (minutes < 60) return `${Math.max(1, minutes)}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

/** Sample stories carry a placeholder source and an example.com link; neither is shown as a real byline. */
export function isPlaceholderSource(source: string | null | undefined, url?: string | null): boolean {
  return /^sample\b/i.test(source ?? "") || /example\.com/i.test(url ?? "");
}

export function byline(source: string | null | undefined, publishedAt: string | null | undefined, now = new Date()): string {
  const name = isPlaceholderSource(source) ? "" : (source ?? "").trim();
  return [name, ago(publishedAt, now)].filter(Boolean).join(" · ");
}

export function realUrl(url: string | null | undefined): string | null {
  if (!url || isPlaceholderSource(null, url)) return null;
  return /^https?:\/\//i.test(url) ? url : null;
}

/** A line that names a company without saying how this story reaches it ("X makes money from Y, so…"). Shown nowhere. */
export function isGenericLine(text: string | null | undefined): boolean {
  return /makes money from .+ so (stronger|weaker) company news/i.test(text ?? "");
}
