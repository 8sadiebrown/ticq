import { Suspense } from "react";
import { notFound } from "next/navigation";
import { GlossaryText, LessonDone, LessonQuiz, PlayButton } from "@/components/client";
import { LESSONS, lessonScript } from "@/lib/catalog";

export function generateStaticParams() {
  return LESSONS.map((lesson) => ({ slug: lesson.slug }));
}

export default function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <Suspense fallback={<p className="muted">Loading lesson…</p>}><Body params={params} /></Suspense>;
}

async function Body({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const lesson = LESSONS.find((item) => item.slug === slug);
  if (!lesson) notFound();
  return (
    <article className="grid" style={{ maxWidth: 760 }}>
      <p className="kicker">About {lesson.minutes} minutes</p>
      <h1>{lesson.title}</h1>
      <p className="muted">{lesson.dek}</p>
      <PlayButton label="Listen to this lesson" tracks={[{ id: lesson.slug, title: lesson.title, text: lessonScript(lesson) }]} />
      {lesson.body.map((paragraph) => (
        <p key={paragraph.slice(0, 24)}><GlossaryText text={paragraph} /></p>
      ))}
      <h2>Check yourself</h2>
      <LessonQuiz questions={lesson.quiz} />
      <LessonDone slug={lesson.slug} />
    </article>
  );
}
