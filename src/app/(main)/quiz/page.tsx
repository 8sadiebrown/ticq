import { Suspense } from "react";
import { submitQuiz } from "@/lib/actions";
import { generateDailyQuiz } from "@/lib/engine/market";
import { localDateKeyInZone } from "@/lib/engine/time";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Daily quiz" };

export default function Page({ searchParams }: { searchParams: Promise<{ score?: string; total?: string }> }) {
  return <Suspense fallback={<p className="muted">Loading quiz…</p>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<{ score?: string; total?: string }> }) {
  const query = await searchParams;
  const world = await pageWorld();
  const date = localDateKeyInZone(new Date(), world.user.timezone);
  const source = world.stories.map((story) => ({
    id: story.id,
    headline: story.headline,
    takeaway: story.takeaway,
    category: story.category,
    tickers: story.tickers.length ? story.tickers : ["none"],
    sentiment: story.sentiment,
  }));
  const questions = generateDailyQuiz(source, date);
  return (
    <div className="grid" style={{ maxWidth: 720 }}>
      <p className="kicker">Daily quiz</p>
      <h1>Three questions from this morning</h1>
      <p className="muted">Streak {world.user.streak}. Same three questions if you already finished {date}.</p>
      {query.score ? <p className="means">You matched {query.score} of {query.total}.</p> : null}
      <form className="grid" action={submitQuiz}>
        <input type="hidden" name="date" value={date} />
        <input type="hidden" name="questions" value={JSON.stringify(source)} />
        {questions.map((question, index) => (
          <div key={question.id} className="panel quiz-question" role="radiogroup" aria-labelledby={`q${index}-prompt`}>
            <p className="quiz-prompt" id={`q${index}-prompt`}>{question.prompt}</p>
            {question.choices.map((choice, choiceIndex) => (
              <label key={choice} className="choice">
                <input type="radio" name={`q${index}`} value={choiceIndex} required />
                <span>{choice}</span>
              </label>
            ))}
          </div>
        ))}
        <button className="btn" type="submit">Submit</button>
      </form>
    </div>
  );
}
