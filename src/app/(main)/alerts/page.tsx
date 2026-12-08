import { Suspense } from "react";
import { Why } from "@/components/why";
import { markAlertsRead, saveSettings } from "@/lib/actions";
import { explainAlert } from "@/lib/engine/explain";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Alerts" };

export default function Page() {
  return <Suspense fallback={<p className="muted">Loading alerts…</p>}><Body /></Suspense>;
}

async function Body() {
  const world = await pageWorld();
  return (
    <div className="grid" style={{ maxWidth: 760 }}>
      <header>
        <p className="kicker">Alerts</p>
        <h1>What should tap you</h1>
        <p className="muted">Price moves, filings, earnings, and high-confidence news impact. Quiet hours still save the in-app note and hold push and email.</p>
      </header>
      <form className="panel grid" action={saveSettings}>
        <input type="hidden" name="timezone" value={world.user.timezone} />
        <input type="hidden" name="experience" value={world.user.experience} />
        <input type="hidden" name="theme" value={world.user.theme} />
        <input type="hidden" name="view" value={world.user.portfolio_view} />
        <input type="hidden" name="regions" value={JSON.parse(world.user.regions).join(", ")} />
        <input type="hidden" name="sectors" value={JSON.parse(world.user.sectors).join(", ")} />
        {world.user.use_practice ? <input type="hidden" name="practice" value="on" /> : null}
        {world.user.use_real ? <input type="hidden" name="real" value="on" /> : null}
        <label className="field">Move threshold %<input name="alert_move" type="number" step="0.5" defaultValue={world.user.alert_move * 100} /></label>
        <label className="field">Quiet from (hour)<input name="quiet_start" type="number" min={0} max={23} defaultValue={world.user.quiet_start} /></label>
        <label className="field">Quiet until (hour)<input name="quiet_end" type="number" min={0} max={23} defaultValue={world.user.quiet_end} /></label>
        <label className="row"><input type="checkbox" name="notify_in_app" defaultChecked={Boolean(world.user.notify_in_app)} /> In the app</label>
        <label className="row"><input type="checkbox" name="notify_push" defaultChecked={Boolean(world.user.notify_push)} /> Web push when keys are set</label>
        <label className="row"><input type="checkbox" name="notify_email" defaultChecked={Boolean(world.user.notify_email)} /> Email when Resend is set</label>
        <button className="btn" type="submit">Save alert preferences</button>
      </form>
      <section className="panel">
        <h2>Rules</h2>
        <ul>
          {world.rules.map((rule) => (
            <li key={rule.id}>{rule.kind} · {rule.ticker} {rule.threshold ? `· ${rule.threshold}` : ""} {rule.forms ? `· ${rule.forms}` : ""}</li>
          ))}
        </ul>
      </section>
      <section className="grid">
        {world.notifications.map((item) => (
          <article key={item.id} className="card">
            <strong>{item.title}</strong>
            <p className="muted">{item.body}</p>
            <Why {...explainAlert(item.title, item.body, item.ticker)} />
          </article>
        ))}
      </section>
      <form action={markAlertsRead}><button className="btn-ghost" type="submit">Mark all read</button></form>
    </div>
  );
}
