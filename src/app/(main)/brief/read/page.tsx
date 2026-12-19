import { io } from "next/cache";
import { Suspense } from "react";
import Link from "next/link";
import { ShareButton } from "@/components/share-button";
import { ArrowLeft } from "lucide-react";
import { PlayButton, SilentModeHint } from "@/components/client";
import { firstSentences } from "@/lib/summaries/extract";
import { cleanCopy } from "@/lib/copy";
import { briefRelevance, filterBriefStories } from "@/lib/engine/relevance";
import { readBriefLabels } from "@/lib/relevance-gemini";
import { buildSharedBriefScript, parseSharedBriefScript } from "@/lib/engine/brief-audio";
import { longDate } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";
import { getTodaysBriefAudio } from "@/lib/tts/brief-audio";

export const metadata = { title: "Read your 7am Brief" };

export default function Page() {
  return (
    <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}>
      <ReadBrief />
    </Suspense>
  );
}

async function ReadBrief() {
  await io();
  const world = await pageWorld();
  const now = new Date();
  const dateLabel = longDate(now, world.user.timezone);
  const recording = await getTodaysBriefAudio(now).catch(() => null);
  // Same script as the recording when one exists; otherwise the shared script tomorrow's recording will read,
  // built from market-relevant stories only.
  const shared = world.stories.filter((story) => !(story as { subscribed?: boolean }).subscribed);
  const stories = filterBriefStories(shared, await readBriefLabels(shared.map((story) => story.id)).catch(() => ({}))).slice(0, 6);
  const script =
    recording?.script ??
    buildSharedBriefScript({
      dateLabel,
      stories: stories.map((story) => {
        const live = Boolean((story as { live?: boolean }).live);
        return { headline: story.headline, takeaway: live ? firstSentences(cleanCopy(story.summary), 2) : story.takeaway, meansForYou: story.meansForYou, live };
      }),
    });
  // Show only market-relevant sections of the script text (the recording itself is left as it was made).
  const full = parseSharedBriefScript(script);
  const sections = full.stories.filter((section) => briefRelevance({ headline: section.headline ?? "", summary: section.body }).keep);
  const parsed = { ...full, stories: sections.length ? sections : full.stories };
  const tracks = recording
    ? [{ id: "recording", title: "Your 7am Brief", text: recording.script, audioUrl: recording.url }]
    : [{ id: "script", title: "Your 7am Brief", text: script }];
  return (
    <article className="grid page read-brief">
      <Link className="back" href="/brief"><ArrowLeft size={18} aria-hidden="true" /> Brief</Link>
      <header>
        <p className="kicker">Read along</p>
        <h1>Your 7am Brief</h1>
        <ShareButton title="Your 7am Brief" text="Today's 7am Brief on Ticq" path="/brief/read" label="Share brief" />
        <p className="muted">{dateLabel}</p>
        <div className="row" style={{ marginTop: 14 }}>
          <PlayButton tracks={tracks} label="Listen" ghost />
        </div>
        <SilentModeHint />
      </header>
      <div className="read-brief-body">
        {parsed.intro ? <p className="muted">{parsed.intro}</p> : null}
        {parsed.stories.length ? (
          <ol className="read-brief-list">
            {parsed.stories.map((section, index) => (
              <li key={index}>
                <h2>{(section.headline ?? "").replace(/[.]$/, "")}</h2>
                {section.body ? <p>{section.body}</p> : null}
              </li>
            ))}
          </ol>
        ) : (
          <p>{script}</p>
        )}
        {parsed.outro ? <p className="faint small">{parsed.outro}</p> : null}
      </div>
    </article>
  );
}
