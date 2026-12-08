import { Suspense } from "react";
import Link from "next/link";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Search" };

export default function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  return <Suspense fallback={<p className="muted">Searching…</p>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q || "").trim().toLowerCase();
  const world = await pageWorld();
  const stories = world.stories.filter((story) => !q || `${story.headline} ${story.takeaway} ${story.tickers.join(" ")}`.toLowerCase().includes(q));
  return (
    <div className="grid">
      <h1>Search</h1>
      <form action="/search"><input name="q" defaultValue={q} aria-label="Search stories" /><button className="btn" type="submit">Search</button></form>
      {stories.map((story) => (
        <p key={story.id}><Link href="/brief"><strong>{story.headline}</strong></Link> — {story.takeaway}</p>
      ))}
    </div>
  );
}
