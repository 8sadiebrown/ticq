import { Suspense } from "react";
import Link from "next/link";
import { LESSONS, suggestedLessons } from "@/lib/catalog";
import { pageWorld } from "@/lib/page-world";
import type { Experience } from "@/lib/engine/types";

export const metadata = { title: "Learn" };

export default function Page() {
  return <Suspense fallback={<p className="muted">Loading lessons…</p>}><Body /></Suspense>;
}

async function Body() {
  const world = await pageWorld();
  const done = new Set(JSON.parse(world.user.lessons_done || "[]") as string[]);
  const suggested = new Set(suggestedLessons(world.user.experience as Experience).map((lesson) => lesson.slug));
  return (
    <div className="grid">
      <header>
        <p className="kicker">Learn</p>
        <h1>Two minutes, then a quiz</h1>
        <p className="muted">Streak {world.user.streak}. Badges {JSON.parse(world.user.badges || "[]").join(", ") || "none yet"}. Suggested lessons follow your experience. Every lesson stays on this page.</p>
      </header>
      <div className="grid">
        {LESSONS.map((lesson) => (
          <Link key={lesson.slug} href={`/learn/${lesson.slug}`} className="card">
            <p className="badge">{suggested.has(lesson.slug) ? "Suggested" : "Lesson"} {done.has(lesson.slug) ? "· done" : ""}</p>
            <h2>{lesson.title}</h2>
            <p className="muted">{lesson.dek}</p>
            <p className="faint">About {lesson.minutes} min</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
