/**
 * Market-relevance filter for the 7am Brief (audio script and the readable brief). Pure and deterministic:
 * a keyword/category score decides, and a cached Gemini label can override it when one exists.
 * Keeps markets, the economy, companies, central banks, market-moving policy and regulation, earnings,
 * commodities, and geopolitics with a clear market impact. Drops entertainment, celebrity, sports and
 * lifestyle stories, and stories whose summary does not match the headline or is boilerplate.
 */
import { similarity } from "../summaries/extract";

export type RelevanceStory = {
  id?: string;
  headline: string;
  summary?: string | null;
  takeaway?: string | null;
  category?: string | null;
  source?: string | null;
  tickers?: string[] | null;
};

export type GeminiLabel = "relevant" | "off-topic";

const MARKET = /\b(stocks?|shares?|markets?|wall street|s&p|nasdaq|dow|earnings|revenue|profits?|guidance|investors?|equit(y|ies)|bonds?|treasur(y|ies)|yields?|fed|federal reserve|fomc|powell|central bank|ecb|boj|interest rates?|rate (cut|hike)s?|inflation|cpi|pce|gdp|jobs|jobless|payrolls|unemployment|economy|economic|recession|oil|opec|crude|brent|wti|gas prices?|gold|commodit(y|ies)|copper|dollar|yen|euro|currenc(y|ies)|tariffs?|trade (war|deal|truce)|sanctions?|ipo|merger|acquisition|takeover|buybacks?|dividends?|bank|banks|ceo|quarterly|futures|etfs?|shutdown|debt|deficit|budget|tax(es)?|stimulus|housing|mortgage)\b/gi;

/** Geopolitical events that usually move markets (energy, trade, sanctions, shipping). */
const GEO_MARKET = /\b(war|invasion|ceasefire|missile|strikes?|attack(s|ed)? on (tankers?|ships?)|shipping|red sea|strait of hormuz|sanctions?|opec|embargo|export controls?|trade talks)\b/gi;

const OFF_TOPIC = /\b(golden globes?|oscars?|academy awards?|grammys?|emmys?|box[- ]office|celebrity|celebrities|actors?|actress(es)?|hollywood|movie|film (festival|premiere)|red carpet|netflix series|tv series|singer|album|concert|tour dates?|nfl|nba|mlb|nhl|premier league|world cup|super bowl|touchdowns?|playoffs?|recipe|fashion week|horoscope|royal family|wedding|dating)\b/gi;

const BOILERPLATE = /(here'?s a quick explainer|quick explainer on the procedure|returning back to the chamber|as mps are returning|subscribers enjoy|subscribe (now|to)|sign up (for|to) our|click here|watch (the )?(video|live)|read more:|photo essay|in pictures|live updates?:?$)/i;

function count(text: string, pattern: RegExp): number {
  return (text.match(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`)) ?? []).length;
}

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** The summary is boilerplate, a procedural aside, or about something other than the headline. */
export function summaryOffHeadline(headline: string, summary: string | null | undefined): boolean {
  const text = (summary ?? "").trim();
  if (!text) return false;
  if (BOILERPLATE.test(text)) return true;
  // Very little word overlap, and the summary has no market words tying it back to the headline.
  if (words(text) >= 12 && similarity(headline, text) < 0.08 && count(text, MARKET) === 0 && count(headline, MARKET) > 0) return true;
  return false;
}

export type RelevanceVerdict = { keep: boolean; score: number; reason: string };

/** Keyword/category score. Positive means market-relevant. */
export function relevanceScore(story: RelevanceStory): number {
  const headline = story.headline ?? "";
  const summary = story.summary ?? "";
  let score = 0;
  score += Math.min(4, count(headline, MARKET)) * 2;
  score += Math.min(4, count(summary, MARKET));
  score += Math.min(2, count(`${headline} ${summary}`, GEO_MARKET));
  if ((story.tickers ?? []).length) score += 2;
  if (/business|finance|market|econom|earnings|commodit|forex|merger/i.test(story.category ?? "")) score += 2;
  if (/top news|general/i.test(story.category ?? "")) score += 0;
  if (/entertainment|sport|lifestyle|health|travel|food/i.test(story.category ?? "")) score -= 4;
  // Off-topic words in the headline weigh heavily; in the summary only a little.
  score -= Math.min(3, count(headline, OFF_TOPIC)) * 3;
  score -= Math.min(2, count(summary, OFF_TOPIC));
  return score;
}

export function briefRelevance(story: RelevanceStory, gemini?: GeminiLabel): RelevanceVerdict {
  const summary = story.summary ?? "";
  if (summaryOffHeadline(story.headline, summary)) return { keep: false, score: relevanceScore(story), reason: "summary off headline" };
  const score = relevanceScore(story);
  const headlineOffTopic = OFF_TOPIC.test(story.headline) && count(story.headline, MARKET) === 0;
  OFF_TOPIC.lastIndex = 0;
  if (headlineOffTopic) return { keep: false, score, reason: "off-topic headline" };
  if (gemini === "off-topic" && score < 4) return { keep: false, score, reason: "gemini: off-topic" };
  if (gemini === "relevant" && score >= 0) return { keep: true, score, reason: "gemini: relevant" };
  return score >= 2 ? { keep: true, score, reason: "market keywords" } : { keep: false, score, reason: "no market angle" };
}

/**
 * Filters the brief's stories. If filtering would leave fewer than `minimum`, the best-scoring dropped
 * stories are added back (never off-topic or boilerplate ones), so the brief is never empty.
 */
export function filterBriefStories<T extends RelevanceStory>(stories: T[], labels: Record<string, GeminiLabel> = {}, minimum = 3): T[] {
  const verdicts = stories.map((story) => ({ story, verdict: briefRelevance(story, story.id ? labels[story.id] : undefined) }));
  const kept = verdicts.filter((v) => v.verdict.keep).map((v) => v.story);
  if (kept.length >= minimum) return kept;
  const refill = verdicts
    .filter((v) => !v.verdict.keep && v.verdict.reason === "no market angle")
    .sort((a, b) => b.verdict.score - a.verdict.score)
    .slice(0, minimum - kept.length)
    .map((v) => v.story);
  return stories.filter((story) => kept.includes(story) || refill.includes(story));
}
