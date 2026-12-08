export type RawStory = {
  id?: string;
  headline: string;
  summary?: string;
  url: string;
  source: string;
  sourceTier: number;
  publishedAt: string;
  tickers?: string[];
  regions?: string[];
  sectors?: string[];
  assetClasses?: string[];
  category?: string;
};

const STOP = new Set([
  "the", "a", "an", "of", "to", "for", "and", "in", "on", "as", "at", "by",
  "from", "with", "after", "before", "its", "it", "is", "are", "be", "that",
]);

export function canonicalUrl(url: string): string {
  try {
    const parsed = new URL(url);
    for (const key of [...parsed.searchParams.keys()]) {
      if (key.startsWith("utm_") || key === "ref" || key === "src") parsed.searchParams.delete(key);
    }
    parsed.hash = "";
    let text = parsed.toString();
    if (text.endsWith("/")) text = text.slice(0, -1);
    return text.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

export function normalizeHeadline(headline: string): string {
  return headline
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokens(headline: string): string[] {
  return normalizeHeadline(headline)
    .split(" ")
    .filter((word) => word.length > 2 && !STOP.has(word));
}

export function jaccard(a: string[], b: string[]): number {
  const left = new Set(a);
  const right = new Set(b);
  if (left.size === 0 && right.size === 0) return 1;
  let intersection = 0;
  for (const word of left) if (right.has(word)) intersection += 1;
  const union = left.size + right.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function dedupeStories<T extends RawStory>(stories: T[], threshold = 0.62): T[] {
  const sorted = [...stories].sort((a, b) => {
    if (b.sourceTier !== a.sourceTier) return b.sourceTier - a.sourceTier;
    return +new Date(b.publishedAt) - +new Date(a.publishedAt);
  });
  const kept: T[] = [];
  for (const story of sorted) {
    const url = canonicalUrl(story.url);
    const words = tokens(story.headline);
    const duplicate = kept.find((existing) => {
      if (canonicalUrl(existing.url) === url) return true;
      return jaccard(tokens(existing.headline), words) >= threshold;
    });
    if (!duplicate) kept.push(story);
  }
  return kept;
}

const IMPACT_PATTERNS: { re: RegExp; weight: number }[] = [
  { re: /\b(fomc|federal reserve|ecb|boe|boj|rate decision|interest rate)\b/i, weight: 28 },
  { re: /\b(cpi|inflation|payrolls|nonfarm|jobs report|gdp|pce)\b/i, weight: 24 },
  { re: /\b(recession|default|sanctions|invasion|war|tariff)\b/i, weight: 22 },
  { re: /\b(opec|crude|brent|wti)\b/i, weight: 16 },
  { re: /\b(earnings|guidance|profit warning)\b/i, weight: 16 },
  { re: /\b(sec|regulation|antitrust)\b/i, weight: 14 },
  { re: /\b(surprise|emergency|plunge|surge)\b/i, weight: 10 },
];

export function scoreImpact(story: RawStory, now = new Date()): number {
  let score = Math.max(1, Math.min(5, story.sourceTier)) * 8;
  const text = `${story.headline} ${story.summary ?? ""}`;
  for (const pattern of IMPACT_PATTERNS) {
    if (pattern.re.test(text)) score += pattern.weight;
  }
  const ageHours = (now.getTime() - new Date(story.publishedAt).getTime()) / 36e5;
  if (Number.isFinite(ageHours)) {
    if (ageHours < 6) score += 12;
    else if (ageHours < 18) score += 6;
    else if (ageHours > 48) score -= 10;
  }
  score += Math.min(8, (story.tickers?.length ?? 0) * 2);
  return Math.max(1, Math.min(99, Math.round(score)));
}

export type RankContext = {
  now?: Date;
  watchlist?: string[];
  holdings?: string[];
  regions?: string[];
  sectors?: string[];
};

export function rankStories<T extends RawStory>(stories: T[], context: RankContext = {}): (T & { impactScore: number; rankScore: number })[] {
  const now = context.now ?? new Date();
  const watch = new Set([...(context.watchlist ?? []), ...(context.holdings ?? [])].map((t) => t.toUpperCase()));
  const regions = new Set((context.regions ?? []).map((r) => r.toLowerCase()));
  const sectors = new Set((context.sectors ?? []).map((s) => s.toLowerCase()));
  return stories
    .map((story) => {
      const impactScore = scoreImpact(story, now);
      let rankScore = impactScore;
      const tickers = (story.tickers ?? []).map((t) => t.toUpperCase());
      if (tickers.some((ticker) => watch.has(ticker))) rankScore += 14;
      if ((story.regions ?? []).some((region) => regions.has(region.toLowerCase()))) rankScore += 6;
      if ((story.sectors ?? []).some((sector) => sectors.has(sector.toLowerCase()))) rankScore += 6;
      return { ...story, impactScore, rankScore };
    })
    .sort((a, b) => b.rankScore - a.rankScore || b.impactScore - a.impactScore);
}

export type Sentiment = "positive" | "negative" | "neutral" | "mixed";

export function inferSentiment(text: string): Sentiment {
  const negative = (text.match(/\b(fall|falls|drop|drops|cut|cuts|miss|lawsuit|soft|weak|squeeze|delinquen|disappoint|tight|risk|hurt|lower)\b/gi) ?? []).length;
  const positive = (text.match(/\b(rise|rises|gain|gains|beat|raise|raises|strong|firm|growth|record|boost)\b/gi) ?? []).length;
  if (positive > 0 && negative > 0) return "mixed";
  if (positive > negative) return "positive";
  if (negative > positive) return "negative";
  return "neutral";
}
