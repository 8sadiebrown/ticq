import { composeSummary } from "./extract";

/** Built-in sample stories carry a written `detail` paragraph; its first sentences are their summary. */
export function withSampleSummaries<T extends { headline: string }>(stories: T[]): T[] {
  return stories.map((story) => {
    const row = story as T & { summary?: string; detail?: string; live?: boolean };
    if (row.live || row.summary || !row.detail) return story;
    const summary = composeSummary(row.headline, [row.detail]);
    return summary ? { ...story, summary } : story;
  });
}
