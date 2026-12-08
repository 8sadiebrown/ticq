import { bestMatches, parseNewsRss, type SearchHit } from "./extract";
import type { FetchLike } from "./fetcher";

/**
 * The real publisher article behind a feed link. Finnhub company-news links are finnhub.io redirects and its
 * Reuters links are Google News pages that never redirect for a server; neither should be what "Read full
 * article" opens. Redirects are followed server-side; for a Google News page, the same story is found through
 * a public news-search feed: the publisher's own copy when it is listed, otherwise a free outlet's copy.
 */

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Links that are not the article itself. */
const WRAPPER_HOSTS = /(^|\.)(finnhub\.io|news\.google\.com|bing\.com|feedproxy\.google\.com|go\.redirectingat\.com)$/i;
/** Links that do not redirect for a server, so only a search can find the article. */
const NO_REDIRECT_HOSTS = /(^|\.)news\.google\.com$/i;
/** Hosts whose copies of wire stories open cleanly in a browser, preferred when the publisher's own copy is not listed. */
const GOOD_COPY_HOSTS = /(^|\.)(finance\.yahoo\.com|yahoo\.com|cnbc\.com|apnews\.com|usnews\.com|nbcnews\.com|cbsnews\.com|abcnews\.go\.com|marketscreener\.com|investing\.com|theguardian\.com|bbc\.com|npr\.org|cnn\.com|foxbusiness\.com|nasdaq\.com|miamiherald\.com|kansascity\.com|straitstimes\.com|channelnewsasia\.com|thestar\.com\.my|euronews\.com|aljazeera\.com)$/i;

export function hostOf(url: string | null | undefined): string {
  try {
    return new URL(url ?? "").hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** True when a link has to be resolved before it can be shown. */
export function needsResolve(url: string | null | undefined): boolean {
  const host = hostOf(url);
  return Boolean(host) && WRAPPER_HOSTS.test(host);
}

/** A link that is safe to show as the article: a real http(s) page that is not a redirect wrapper. */
export function directLink(url: string | null | undefined): string | null {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  return needsResolve(url) ? null : url;
}

export type LinkResult = { articleUrl: string | null; via: "redirect" | "publisher" | "copy" | "none"; status: string };

async function followRedirects(fetcher: FetchLike, url: string, timeoutMs: number): Promise<{ finalUrl: string; status: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(url, { redirect: "follow", signal: controller.signal, headers: { "user-agent": UA, accept: "text/html,*/*;q=0.8" } });
    response.body?.cancel().catch(() => undefined);
    return { finalUrl: response.url || url, status: String(response.status) };
  } catch (error) {
    return { finalUrl: url, status: (error as Error).name === "AbortError" ? "timeout" : "error" };
  } finally {
    clearTimeout(timer);
  }
}

function publisherPattern(source: string | undefined): RegExp | null {
  const name = (source ?? "").toLowerCase();
  if (name.includes("reuters")) return /(^|\.)reuters\.com$/i;
  if (name.includes("cnbc")) return /(^|\.)cnbc\.com$/i;
  if (name.includes("yahoo")) return /(^|\.)yahoo\.com$/i;
  if (name.includes("benzinga")) return /(^|\.)benzinga\.com$/i;
  if (name.includes("seekingalpha") || name.includes("seeking alpha")) return /(^|\.)seekingalpha\.com$/i;
  return null;
}

/** Best article link among search hits for this headline: the publisher's own page, else a clean free copy, else any real page. */
export function pickArticle(headline: string, source: string | undefined, hits: SearchHit[]): { url: string; via: "publisher" | "copy" } | null {
  const real = hits.filter((hit) => /^https?:\/\//.test(hit.url) && !needsResolve(hit.url));
  const matches = bestMatches(headline, real, 0.7, 8);
  if (!matches.length) return null;
  const own = publisherPattern(source);
  const mine = own ? matches.find((hit) => own.test(hostOf(hit.url))) : undefined;
  if (mine) return { url: mine.url, via: "publisher" };
  const good = matches.find((hit) => GOOD_COPY_HOSTS.test(hostOf(hit.url)));
  return { url: (good ?? matches[0]).url, via: "copy" };
}

async function search(fetcher: FetchLike, query: string): Promise<SearchHit[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetcher(`https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`, { signal: controller.signal, headers: { "user-agent": UA } });
    return response.ok ? parseNewsRss(await response.text()) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveArticleUrl(input: { url: string; headline: string; source?: string; copyUrl?: string | null }, fetcher: FetchLike = fetch): Promise<LinkResult> {
  if (!needsResolve(input.url)) return { articleUrl: directLink(input.url), via: "redirect", status: "direct" };
  let status = "shell";
  if (!NO_REDIRECT_HOSTS.test(hostOf(input.url))) {
    const followed = await followRedirects(fetcher, input.url, 6000);
    status = followed.status;
    // A publisher that answers bots with 401/403 still sent us to its real article URL; a reader's browser opens it.
    if (directLink(followed.finalUrl) && followed.finalUrl !== input.url) return { articleUrl: followed.finalUrl, via: "redirect", status };
  }
  const first = pickArticle(input.headline, input.source, await search(fetcher, input.headline));
  if (first?.via === "publisher") return { articleUrl: first.url, via: "publisher", status };
  // One more try for the publisher's own copy ("<headline> Reuters"), then the best free copy.
  const again = publisherPattern(input.source) ? pickArticle(input.headline, input.source, await search(fetcher, `${input.headline} ${input.source}`)) : null;
  if (again?.via === "publisher") return { articleUrl: again.url, via: "publisher", status };
  const copy = first ?? again;
  // The free copy the summary was read from (server-rendered, opens cleanly) beats a JS-only aggregator copy.
  if (copy && !GOOD_COPY_HOSTS.test(hostOf(copy.url)) && input.copyUrl && directLink(input.copyUrl)) return { articleUrl: input.copyUrl, via: "copy", status };
  if (copy) return { articleUrl: copy.url, via: "copy", status };
  if (input.copyUrl && directLink(input.copyUrl)) return { articleUrl: input.copyUrl, via: "copy", status };
  return { articleUrl: null, via: "none", status };
}
