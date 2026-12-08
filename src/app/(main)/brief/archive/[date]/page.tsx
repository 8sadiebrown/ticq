import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { get } from "@/lib/db";
import { StoryCard } from "@/components/story";
import { longDate } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";
import { getEdition, snapshotOf, type StorySnapshot } from "@/lib/story-read";

export const metadata = { title: "Past brief" };

type Props = { params: Promise<{ date: string }> };

export default function Page(props: Props) {
  return <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}><Body {...props} /></Suspense>;
}

async function Body({ params }: Props) {
  const { date } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();
  const world = await pageWorld();
  let stories: StorySnapshot[] = (await getEdition(date)) ?? [];
  if (!stories.length) {
    // Older briefs saved only the story ids; read them from the stories still on file.
    const row = await get<{ payload: string }>("select payload from documents where kind = 'brief' and id = ?", [`${world.user.id}:${date}`]);
    const ids = row ? ((JSON.parse(row.payload) as { storyIds?: string[] }).storyIds ?? []) : [];
    stories = ids.map((id) => world.stories.find((story) => story.id === id)).filter((story) => story !== undefined).map(snapshotOf);
  }
  const chains = world.chainsFor(stories);
  return (
    <div className="grid">
      <Link className="back" href="/brief/archive"><ArrowLeft size={18} aria-hidden="true" /> Past briefs</Link>
      <header>
        <p className="kicker">7am Brief</p>
        <h1>{longDate(new Date(`${date}T12:00:00Z`), "UTC")}</h1>
      </header>
      {stories.length ? (
        <div className="feed">
          {stories.map((story) => (
            <StoryCard key={story.id} story={story} chains={chains.filter((chain) => chain.storyId === story.id)} href={`/story/${encodeURIComponent(story.id)}?d=${date}`} />
          ))}
        </div>
      ) : (
        <p className="muted">This brief&apos;s stories are no longer on file.</p>
      )}
    </div>
  );
}
