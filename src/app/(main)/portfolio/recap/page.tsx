import { Suspense } from "react";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Weekly recap" };

export default function Page() {
  return <Suspense fallback={<p className="muted">Loading recap…</p>}><Body /></Suspense>;
}

async function Body() {
  const world = await pageWorld();
  const recap = world.recap as { takeaway: string; meansForYou: string; sections: { label: string; text: string }[]; detail: string } | null;
  if (!recap) return <p>No Sunday recap yet.</p>;
  return (
    <div className="grid" style={{ maxWidth: 760 }}>
      <p className="kicker">Sunday evening</p>
      <h1>Weekly recap</h1>
      <article className="panel">
        <h2>{recap.takeaway}</h2>
        <p className="means">{recap.meansForYou}</p>
        {recap.sections.map((section) => (
          <p key={section.label}><strong>{section.label}. </strong>{section.text}</p>
        ))}
        <p className="detail">{recap.detail}</p>
      </article>
    </div>
  );
}
