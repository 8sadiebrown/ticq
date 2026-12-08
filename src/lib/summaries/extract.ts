import { parse, type HTMLElement } from "node-html-parser";

/**
 * Builds a short factual summary of a news article from what its own page publishes: the description
 * tags and the first paragraphs. Only a few sentences are kept (well under 80 words), never the article.
 * Nothing here invents text: if the page has nothing usable, the result is "".
 */

export const MAX_SUMMARY_WORDS = 75;
export const MAX_SUMMARY_SENTENCES = 4;
const MIN_SUMMARY_WORDS = 15;

const BOILERPLATE = /\b(subscribe|sign up|sign in|log in|newsletter|cookies?|advertisement|all rights reserved|click here|read more|getty images|reporting by|editing by|our standards|thomson reuters trust|download the app|follow us|share this|terms of (use|service)|privacy policy|javascript|enable js|your browser|continue reading|for more (news|information)|disclosure|i\/we|not investment advice|motley fool has)\b/i;
const DATELINE = /^(?:[A-Z][A-Z .'-]{2,30}(?:,\s*[A-Za-z .]+)?\s*\((?!Reuters|AP|Bloomberg|AFP)[^)]{2,30}\)\s*[-–—:]\s*|[A-Z][A-Z]{2,20}:\s+)|^(?:[Bb]y [^.]{2,60}?\s+)?(?:[A-Z][A-Za-z.'\- ]{1,40}(?:,\s*[A-Z][A-Za-z.'\- ]{1,30})?,?\s+)?(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}\s*)?\((?:Reuters|AP|Bloomberg|AFP|Dow Jones)\)\s*[-–—:]\s*/;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", mdash: "—", ndash: "–", hellip: "…" };

export function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (match, name) => ENTITIES[name.toLowerCase()] ?? match);
}

export function tidy(text: string): string {
  return decodeEntities(
    text
      // Inline tags sit inside words and numbers ("-5.<span>72</span>%"); block tags separate text.
      .replace(/<\/?(?:span|a|b|i|em|strong|sup|sub|abbr|mark|small|u)\b[^>]*>/gi, "")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, "")
    // Stock-quote widgets inside prose: "( NVDA -5.72% )", "(NASDAQ:AAPL)".
    .replace(/\(\s*(?:(?:NASDAQ|NYSE|AMEX)\s*:\s*)?[A-Z.]{1,6}(?:,\s*Financials)?\s*[-+−]?\s*\d+(?:\.\d+)?%?\s*\)/g, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?%])/g, "$1")
    .trim();
}

/** Photo captions and credits read like sentences but describe a picture, not the news. */
const CAPTION = /^(?:FILE PHOTO|PHOTO|Image|Pictured|Watch)\b|REUTERS\/|\bAFP via Getty\b|,\s*(?:in\s+)?[A-Z][A-Za-z .]+,\s*(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s*\d{4}\.?$|\b(?:speaks|gestures|poses|is seen|are seen|walk past|pass by)\b[^.]*\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s*\d{4}/;

function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Splits prose into sentences, keeping abbreviations like "U.S." and "Inc." intact. Drops a cut-off last fragment. */
export function sentences(text: string): string[] {
  const clean = tidy(text)
    .replace(DATELINE, "")
    .replace(/\s*(\.\.\.|…)\s*$/, "…")
    .replace(/\b([ap])\.\s?m\./gi, "$1m")
    .replace(/\b(U)\.(S|K|N)\./g, "$1$2")
    .replace(/(\d)\.(\d)/g, "$1·$2");
  const parts = clean.match(/[^.!?…]+(?:[.!?]+["”’)]*|…|$)/g) ?? [];
  const merged: string[] = [];
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    const previous = merged[merged.length - 1];
    // "U.S." / "Inc." / "No. 2" / "3.5%" split badly; glue short or lowercase-led pieces back on.
    if (previous && (/\b(?:[A-Z]|U\.S|Inc|Corp|Co|Ltd|Mr|Ms|Dr|St|No|vs|Jan|Feb|Aug|Sept?|Oct|Nov|Dec)\.$/.test(previous) || /^[a-z0-9%,]/.test(part))) {
      merged[merged.length - 1] = `${previous}${/^[%,]/.test(part) ? "" : " "}${part}`;
    } else {
      merged.push(part);
    }
  }
  return merged
    .map((sentence) => sentence.trim().replace(/·/g, ".").replace(/\b([ap])m\b/g, "$1.m."))
    .filter((sentence) => /[.!?]["”’)]*$/.test(sentence)) // a fragment cut off with "…" is not a sentence
    .filter((sentence) => !sentence.endsWith("?")) // rhetorical questions are not facts
    .filter((sentence) => words(sentence) >= 5 && !BOILERPLATE.test(sentence) && !CAPTION.test(sentence));
}

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9$% ]+/g, " ")
      .split(/\s+/)
      .filter((word) => word.length > 2 && !STOP.has(word)),
  );
}
const STOP = new Set(["the", "and", "for", "with", "that", "this", "from", "after", "into", "over", "its", "has", "have", "are", "was", "were", "will", "says", "said", "amid", "as", "on", "of", "to", "in", "a", "an", "reuters"]);

/** Word overlap between two texts, 0..1. Used to match the same story across outlets and to drop repeats. */
export function similarity(a: string, b: string): number {
  const left = tokens(a);
  const right = tokens(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return (2 * shared) / (left.size + right.size);
}

/**
 * Picks 2–4 sentences: description first (it is written as a summary), then the opening paragraphs, skipping
 * anything that only repeats the headline or a sentence already taken. Returns "" when under MIN_SUMMARY_WORDS.
 */
export function composeSummary(headline: string, pieces: string[]): string {
  const picked: string[] = [];
  let count = 0;
  for (const piece of pieces) {
    for (const sentence of sentences(piece)) {
      if (similarity(sentence, headline) > 0.85 && words(sentence) < 25) continue;
      if (picked.some((taken) => similarity(taken, sentence) > 0.6)) continue;
      const size = words(sentence);
      if (count + size > MAX_SUMMARY_WORDS) {
        if (picked.length) return finish(picked, count);
        continue;
      }
      picked.push(sentence);
      count += size;
      if (picked.length >= MAX_SUMMARY_SENTENCES) return finish(picked, count);
    }
  }
  return finish(picked, count);
}

function finish(picked: string[], count: number): string {
  return count >= MIN_SUMMARY_WORDS ? picked.join(" ") : "";
}

/** True when a feed's own summary is missing, repeats the headline, or is a short teaser. */
export function weakSummary(headline: string, summary: string | null | undefined, source?: string): boolean {
  const text = tidy(summary ?? "").replace(new RegExp(`\\s+${(source ?? "Reuters").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i"), "");
  if (words(text) < 12) return true;
  return similarity(text, headline) > 0.85 && words(text) <= words(headline) + 4;
}

/** The feed summary, trimmed to the same short shape as an extracted one. */
export function trimSummary(headline: string, summary: string): string {
  return composeSummary(headline, [summary]);
}

type JsonLd = { "@type"?: string | string[]; "@graph"?: JsonLd[]; description?: string; articleBody?: string; headline?: string };

function jsonLdPieces(root: HTMLElement): { description: string; body: string } {
  let description = "";
  let body = "";
  for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data = JSON.parse(script.text) as JsonLd | JsonLd[];
      const queue: JsonLd[] = Array.isArray(data) ? [...data] : [data];
      while (queue.length) {
        const node = queue.shift();
        if (!node || typeof node !== "object") continue;
        if (Array.isArray(node["@graph"])) queue.push(...node["@graph"]);
        const type = [node["@type"]].flat().join(" ");
        if (!/Article|Posting|Report/i.test(type)) continue;
        if (!description && typeof node.description === "string") description = node.description;
        if (!body && typeof node.articleBody === "string") body = node.articleBody.slice(0, 1500);
      }
    } catch {
      // A broken JSON-LD block is common; skip it.
    }
  }
  return { description, body };
}

function meta(root: HTMLElement, selector: string): string {
  return root.querySelector(selector)?.getAttribute("content")?.trim() ?? "";
}

/** Real prose, not obfuscated tokens or a navigation strip. */
function readable(text: string): boolean {
  const odd = (text.match(/[(){}[\]=_~;<>|\\^]/g) ?? []).length;
  if (odd > 3) return false;
  if (/skip to (main )?content|skip to navigation/i.test(text)) return false;
  return /[a-z]{3,} [a-z]{2,} [a-z]{3,}/.test(text);
}

/** Opening paragraphs of the article body, ignoring captions, bylines and promos. Pages with several
 *  <article> blocks (Yahoo, live blogs) get the block that best matches the page's own description. */
function openingParagraphs(root: HTMLElement, hint: string, limit = 3): string[] {
  const blocks = root.querySelectorAll("article");
  const scopes = blocks.length ? blocks : [root.querySelector("main") ?? root];
  let best: string[] = [];
  let bestScore = -1;
  for (const scope of scopes.slice(0, 12)) {
    const out: string[] = [];
    for (const paragraph of scope.querySelectorAll("p")) {
      if (paragraph.closest("figure, figcaption, aside, nav, footer, form")) continue;
      const text = tidy(paragraph.innerHTML);
      if (text.length < 70 || BOILERPLATE.test(text) || !readable(text)) continue;
      out.push(text);
      if (out.length >= limit) break;
    }
    if (!out.length) continue;
    const score = hint ? similarity(out.join(" "), hint) : out.join(" ").length / 1e4;
    if (score > bestScore) {
      best = out;
      bestScore = score;
    }
  }
  return best;
}

export type PagePieces = { description: string; paragraphs: string[]; title: string };

export function pagePieces(html: string): PagePieces {
  const root = parse(html.slice(0, 1_500_000), { blockTextElements: { script: true, style: false, noscript: false, pre: false } });
  const ld = jsonLdPieces(root);
  const candidates = [ld.description, meta(root, 'meta[property="og:description"]'), meta(root, 'meta[name="twitter:description"]'), meta(root, 'meta[name="description"]')]
    .map(tidy)
    .filter(Boolean);
  const description = candidates.sort((a, b) => words(b) - words(a))[0] ?? "";
  const title = tidy(meta(root, 'meta[property="og:title"]') || root.querySelector("title")?.text || "");
  const paragraphs = openingParagraphs(root, `${title} ${description}`);
  if (!paragraphs.length && ld.body) paragraphs.push(ld.body);
  return { description, paragraphs, title };
}

/** Summary from one article page, or "" when the page is a generic shell (aggregator front page, paywall stub). */
export function summaryFromPage(headline: string, html: string): string {
  const pieces = pagePieces(html);
  if (/aggregated from sources all over the world/i.test(pieces.description)) return "";
  // A site-wide description ("US News is a recognized leader in rankings…") says nothing about this story.
  const body = pieces.paragraphs.join(" ");
  const onTopic = similarity(pieces.description, headline) >= 0.12 || (body && similarity(pieces.description, body) >= 0.2);
  return composeSummary(headline, [onTopic ? pieces.description : "", ...pieces.paragraphs]);
}

export type SearchHit = { title: string; url: string; description: string; source: string };

/** Parses a news-search RSS feed (title, link, description, source). */
export function parseNewsRss(xml: string): SearchHit[] {
  const out: SearchHit[] = [];
  for (const item of xml.match(/<item>[\s\S]*?<\/item>/g) ?? []) {
    const field = (name: string) => tidy(item.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.replace(/^<!\[CDATA\[|\]\]>$/g, "") ?? "");
    let url = field("link");
    const wrapped = url.match(/[?&]url=([^&]+)/);
    if (wrapped) url = decodeURIComponent(wrapped[1]);
    out.push({ title: field("title"), url, description: field("description"), source: field("News:Source") });
  }
  return out;
}

/** Same-story hits, best first. */
export function bestMatches(headline: string, hits: SearchHit[], threshold = 0.7, limit = 3): SearchHit[] {
  return hits
    .map((hit) => ({ hit, score: similarity(headline, hit.title) }))
    .filter((row) => row.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((row) => row.hit);
}

/**
 * Last resort: a search snippet that is the article's own opening line but was cut off mid-sentence.
 * Kept up to the last clause break and marked with an ellipsis, so it is the publisher's words, honestly trimmed.
 */
export function ledeFragment(text: string): string {
  const clean = tidy(text).replace(DATELINE, "").replace(/\s*(\.\.\.|…)\s*$/, "");
  if (words(clean) < 18 || BOILERPLATE.test(clean)) return "";
  const full = sentences(clean);
  if (full.length) return composeSummary("", [clean]);
  const cut = Math.max(clean.lastIndexOf(", "), clean.lastIndexOf("; "), clean.lastIndexOf(" — "));
  const kept = cut > 60 ? clean.slice(0, cut) : clean.split(/\s+/).slice(0, -2).join(" ");
  return words(kept) >= 12 ? `${kept.replace(/[,;:—-]+$/, "").trim()}…` : "";
}

/** The search hit that is the same story (by headline overlap), or null. */
export function bestMatch(headline: string, hits: SearchHit[], threshold = 0.6): SearchHit | null {
  let best: SearchHit | null = null;
  let score = threshold;
  for (const hit of hits) {
    const value = similarity(headline, hit.title);
    if (value >= score && hit.description) {
      best = hit;
      score = value;
    }
  }
  return best;
}

/** The first n sentences of a summary, for previews and the spoken brief. */
export function firstSentences(text: string | null | undefined, n: number): string {
  if (!text) return "";
  const parts = sentences(text);
  return parts.length ? parts.slice(0, n).join(" ") : tidy(text);
}
