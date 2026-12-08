import { cleanCopy } from "../copy";
import { similarity } from "./extract";

type Rankable = { id: string; headline: string; summary?: string; impactScore: number };

export function hasSummary(story: { summary?: string }): boolean {
  return Boolean(cleanCopy(story.summary));
}

/**
 * Brief order: stories that reach your holdings first (by dollar effect), then importance. A story with a
 * real summary beats an equivalent one without, and two versions of the same event appear once (the one
 * with a summary wins).
 */
export function rankForBrief<T extends Rankable>(stories: T[], reach: Map<string, number>, limit: number): T[] {
  const weight = (story: T) => (reach.get(story.id) ?? 0) * (hasSummary(story) ? 1 : 0.75);
  const sorted = [...stories].sort(
    (a, b) => weight(b) - weight(a) || b.impactScore + (hasSummary(b) ? 8 : 0) - (a.impactScore + (hasSummary(a) ? 8 : 0)),
  );
  const picked: T[] = [];
  for (const story of sorted) {
    const twin = picked.findIndex((other) => similarity(other.headline, story.headline) >= 0.55);
    if (twin >= 0) {
      if (!hasSummary(picked[twin]) && hasSummary(story)) picked[twin] = story;
      continue;
    }
    picked.push(story);
    if (picked.length >= limit) break;
  }
  return picked;
}
