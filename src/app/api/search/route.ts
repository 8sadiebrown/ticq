import { currentUser } from "@/lib/auth";
import { LESSONS } from "@/lib/catalog";
import { GLOSSARY } from "@/lib/engine/glossary";
import { searchStocks } from "@/lib/stock-search";
import { loadWorld } from "@/lib/world";

const norm = (value: string) => value.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Header search: matching stocks, recent stories, Learn lessons and glossary terms. Signed-in readers only. */
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 60);
  const world = await loadWorld(user).catch(() => null);
  const yours = world ? [...new Set([...world.holdings.map((holding) => holding.ticker), ...world.watch])].slice(0, 10) : [];
  const headers = { "Cache-Control": "private, no-store" };
  if (!q) return Response.json({ q, stocks: [], stories: [], lessons: [], terms: [], yours }, { headers });
  const lower = norm(q);
  const words = lower.split(" ").filter((word) => word.length >= 2);

  const stocks = await searchStocks(q, 8);

  const stories = (world?.stories ?? [])
    .map((story) => {
      const hay = norm(`${story.headline} ${story.takeaway ?? ""} ${(story.tickers ?? []).join(" ")}`);
      const hits = words.filter((word) => hay.includes(word)).length;
      return { story, score: hay.includes(lower) ? hits + 2 : hits };
    })
    .filter(({ score }) => words.length > 0 && (words.length === 1 ? score > 0 : score >= 2))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(({ story }) => ({ id: story.id, headline: story.headline, source: story.source ?? "" }));

  const lessons = LESSONS
    .filter((lesson) => {
      const hay = norm(`${lesson.title} ${lesson.dek} ${lesson.slug.replace(/-/g, " ")}`);
      return words.length > 0 && words.some((word) => word.length >= 3 && hay.includes(word));
    })
    .slice(0, 4)
    .map((lesson) => ({ slug: lesson.slug, title: lesson.title, dek: lesson.dek }));

  const definitions = new Set<string>();
  const terms = GLOSSARY
    .filter((entry) => norm(entry.term).includes(lower) || (lower.length >= 4 && norm(entry.definition).includes(lower)))
    .filter((entry) => {
      if (definitions.has(entry.definition)) return false;
      definitions.add(entry.definition);
      return true;
    })
    .slice(0, 3)
    .map((entry) => ({ term: entry.term, definition: entry.definition, href: entry.lessonSlug ? `/learn/${entry.lessonSlug}` : "/learn" }));

  return Response.json({ q, stocks, stories, lessons, terms, yours }, { headers });
}
