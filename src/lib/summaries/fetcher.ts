import { bestMatches, composeSummary, ledeFragment, pagePieces, parseNewsRss, similarity, summaryFromPage, type SearchHit } from "./extract";

/**
 * Finds a real summary for one story without any account or paid API:
 * 1. the article page itself (description tags + opening paragraphs),
 * 2. if the publisher blocks robots (Reuters) or the link is an aggregator shell (Google News),
 *    the same story at a free-to-read outlet found through a public news-search RSS feed.
 * Every step has a timeout; failures are recorded, never thrown.
 */

export const BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const PAGE_TIMEOUT_MS = 6000;
const MAX_BYTES = 1_500_000;

/** Links that never yield article text when fetched directly. */
const SHELL_HOSTS = /(^|\.)news\.google\.com$|(^|\.)msn\.com$|(^|\.)bing\.com$/i;
/** Publishers that answer robots with 401/403 or a paywall; go straight to a free copy. */
const BLOCKED_HOSTS = /(^|\.)(reuters\.com|wsj\.com|ft\.com|bloomberg\.com|barrons\.com|economist\.com|nytimes\.com|beincrypto\.com)$/i;
/** Free outlets whose pages are server-rendered and carry wire copy. */
const FREE_HOSTS = /(^|\.)(finance\.yahoo\.com|yahoo\.com|cnbc\.com|apnews\.com|usnews\.com|marketscreener\.com|investopedia\.com|fxempire\.com|cbsnews\.com|abcnews\.go\.com|nbcnews\.com|theguardian\.com|bbc\.com|bbc\.co\.uk|npr\.org|axios\.com|cnn\.com|foxbusiness\.com|thestreet\.com|fool\.com|benzinga\.com|seekingalpha\.com|nasdaq\.com|zacks\.com|forbes\.com|businessinsider\.com|marketwatch\.com|usatoday\.com|euronews\.com|aljazeera\.com|channelnewsasia\.com|straitstimes\.com|scmp\.com|japantimes\.co\.jp|investing\.com)$/i;

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type SummaryResult = {
  summary: string;
  /** "page": the article itself; "search": the same story at another outlet; "none": nothing usable found. */
  via: "page" | "search" | "none";
  /** Where the text came from (host), for the coverage report. */
  from: string;
  /** Why the original link gave nothing: an HTTP status, "shell", "blocked", "timeout", "empty". */
  originalStatus: string;
  /** The page the summary was read from, when it was a real article page. */
  sourceUrl?: string;
};

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

async function getText(fetcher: FetchLike, url: string, timeoutMs = PAGE_TIMEOUT_MS): Promise<{ status: string; text: string; finalUrl: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: { "user-agent": BROWSER_UA, accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "accept-language": "en-US,en;q=0.9" },
    });
    if (!response.ok) return { status: String(response.status), text: "", finalUrl: response.url || url };
    const reader = response.body?.getReader();
    if (!reader) return { status: "200", text: await response.text(), finalUrl: response.url || url };
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      size += value.length;
    }
    reader.cancel().catch(() => undefined);
    const merged = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }
    return { status: "200", text: new TextDecoder("utf-8").decode(merged), finalUrl: response.url || url };
  } catch (error) {
    return { status: (error as Error).name === "AbortError" ? "timeout" : "error", text: "", finalUrl: url };
  } finally {
    clearTimeout(timer);
  }
}

async function fromPage(fetcher: FetchLike, url: string, headline: string): Promise<{ summary: string; status: string; finalUrl: string }> {
  const page = await getText(fetcher, url);
  if (!page.text) return { summary: "", status: page.status, finalUrl: page.finalUrl };
  const finalHost = host(page.finalUrl);
  if (SHELL_HOSTS.test(finalHost)) return { summary: "", status: "shell", finalUrl: page.finalUrl };
  if (BLOCKED_HOSTS.test(finalHost)) return { summary: "", status: "blocked", finalUrl: page.finalUrl };
  // A redirect can land on a different (updated) story; only trust it when the page is about this headline.
  const pieces = pagePieces(page.text);
  if (pieces.title && similarity(pieces.title, headline) < 0.35 && similarity(pieces.description, headline) < 0.2) return { summary: "", status: "mismatch", finalUrl: page.finalUrl };
  const summary = summaryFromPage(headline, page.text);
  return { summary, status: summary ? "200" : "empty", finalUrl: page.finalUrl };
}

async function search(fetcher: FetchLike, query: string): Promise<SearchHit[]> {
  const page = await getText(fetcher, `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`, 5000);
  return page.text ? parseNewsRss(page.text) : [];
}

/** The same story at a free outlet: search by headline, prefer free server-rendered hosts, read that page. */
async function fromSearch(fetcher: FetchLike, headline: string, deadline: number): Promise<{ summary: string; from: string; url?: string }> {
  let fallback: { summary: string; from: string; url?: string } = { summary: "", from: "" };
  for (const query of [headline, `${headline} site:finance.yahoo.com`]) {
    if (Date.now() > deadline) break;
    const hits = (await search(fetcher, query)).filter((hit) => hit.url && !BLOCKED_HOSTS.test(host(hit.url)));
    const readable = hits
      .filter((hit) => !SHELL_HOSTS.test(host(hit.url)))
      .sort((a, b) => Number(FREE_HOSTS.test(host(b.url))) - Number(FREE_HOSTS.test(host(a.url))));
    for (const match of bestMatches(headline, readable, 0.7, 3)) {
      if (Date.now() > deadline) break;
      const page = await fromPage(fetcher, match.url, headline);
      if (page.summary) return { summary: page.summary, from: host(match.url), url: page.finalUrl || match.url };
    }
    // The search snippet is the outlet's own opening line. Complete sentences first, a trimmed lede last.
    if (!fallback.summary) {
      for (const hit of bestMatches(headline, hits, 0.8, 3)) {
        const whole = composeSummary(headline, [hit.description]);
        if (whole) return { summary: whole, from: host(hit.url), url: hit.url };
        const lede = ledeFragment(hit.description);
        if (lede) {
          fallback = { summary: lede, from: host(hit.url), url: hit.url };
          break;
        }
      }
    }
  }
  return fallback;
}

export async function findSummary(input: { url: string; headline: string }, fetcher: FetchLike = fetch, budgetMs = 15000): Promise<SummaryResult> {
  const deadline = Date.now() + budgetMs;
  const original = host(input.url);
  let originalStatus = "skipped";
  if (input.url && !SHELL_HOSTS.test(original) && !BLOCKED_HOSTS.test(original)) {
    const page = await fromPage(fetcher, input.url, input.headline);
    if (page.summary) return { summary: page.summary, via: "page", from: host(page.finalUrl), originalStatus: "200", sourceUrl: page.finalUrl };
    originalStatus = page.status;
  } else {
    originalStatus = SHELL_HOSTS.test(original) ? "shell" : "blocked";
  }
  const found = await fromSearch(fetcher, input.headline, deadline);
  if (found.summary) return { summary: found.summary, via: "search", from: found.from, originalStatus, sourceUrl: found.url };
  return { summary: "", via: "none", from: "", originalStatus };
}
