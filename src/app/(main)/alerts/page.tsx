import { Suspense } from "react";
import Link from "next/link";
import { markAlertsRead, saveSettings } from "@/lib/actions";
import { RuleSwitch, SaveForm } from "@/components/controls";
import { ruleLabel } from "@/lib/engine/alerts";
import { ago, cleanCopy } from "@/lib/copy";
import { pageWorld } from "@/lib/page-world";
import { all } from "@/lib/db";

export const metadata = { title: "Alerts" };

export default function Page() {
  return <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}><Body /></Suspense>;
}

function alertTitle(title: string) {
  const out = title.replace(/^Ticq\s*·\s*/i, "");
  return out.charAt(0).toUpperCase() + out.slice(1);
}

async function Body() {
  const world = await pageWorld();
  const pushReady = Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
  const emailReady = Boolean(process.env.RESEND_API_KEY);
  const unread = world.notifications.filter((item) => !item.read).length;
  const recent = world.notifications.slice(0, 30);
  // News alerts remember their story; such an alert opens the story and shows what happened.
  const links = recent.length
    ? await all<{ id: string; payload: string }>(
        `select id, payload from documents where kind = 'alert_story' and id in (${recent.map(() => "?").join(",")})`,
        recent.map((item) => `${world.user.id}:${item.id}`),
      ).catch(() => [])
    : [];
  const storyFor = new Map(links.map((row) => [row.id.slice(world.user.id.length + 1), (JSON.parse(row.payload) as { storyId: string }).storyId]));
  const chainStory = (body: string) => world.impact.chains.find((chain) => cleanCopy(chain.takeaway) === cleanCopy(body))?.storyId;
  return (
    <div className="grid page">
      <header className="page-head section-head">
        <h1>Alerts</h1>
        {unread ? <form action={markAlertsRead}><button className="btn-ghost" type="submit">Mark all read</button></form> : null}
      </header>
      {world.notifications.length ? (
        <div className="list">
          {recent.map((item) => {
            const storyId = storyFor.get(item.id) ?? chainStory(item.body);
            const story = storyId ? world.stories.find((row) => row.id === storyId) : undefined;
            const facts = cleanCopy(story?.summary);
            const body = facts ? `${story!.headline}. ${facts}` : cleanCopy(item.body);
            const when = ago(item.created_at);
            const inner = (
              <>
                <span style={{ minWidth: 0 }}>
                  <span className="row-title clamp-2">{!item.read ? <span className="dot" aria-label="Unread" /> : null}{alertTitle(item.title)}</span>
                  {body ? <span className="row-sub clamp-2">{body}</span> : null}
                  {when ? <span className="s-meta" style={{ marginTop: 4 }}>{when} ago</span> : null}
                </span>
                {item.ticker || storyId ? <span className="chev" aria-hidden="true">›</span> : null}
              </>
            );
            if (storyId) {
              return <Link key={item.id} href={`/story/${encodeURIComponent(storyId)}`} className="list-row link-row">{inner}</Link>;
            }
            return item.ticker ? (
              <Link key={item.id} href={`/watchlist/${item.ticker}`} className="list-row link-row">{inner}</Link>
            ) : (
              <div key={item.id} className="list-row">{inner}</div>
            );
          })}
        </div>
      ) : (
        <p className="muted">No alerts yet. When a holding moves, files, or reports, it shows up here.</p>
      )}
      <section className="panel">
        <h2>Alert me about</h2>
        {world.rules.length === 0 ? <p className="muted">No rules yet. Save your preferences below to add the standard set.</p> : null}
        <ul className="rules">
          {world.rules.map((rule) => (
            <li key={rule.id} className="rule-row">
              <span>{ruleLabel({ kind: rule.kind, ticker: rule.ticker, threshold: rule.threshold, forms: rule.forms }, world.user.alert_move)}</span>
              <RuleSwitch id={rule.id} enabled={Boolean(rule.enabled)} label={ruleLabel({ kind: rule.kind, ticker: rule.ticker, threshold: rule.threshold, forms: rule.forms }, world.user.alert_move)} />
            </li>
          ))}
        </ul>
      </section>
      <details className="panel panel-details">
        <summary>Delivery and quiet hours</summary>
      <SaveForm action={saveSettings} label="Save alert preferences">
        <input type="hidden" name="timezone" value={world.user.timezone} />
        <input type="hidden" name="experience" value={world.user.experience} />
        <input type="hidden" name="theme" value={world.user.theme} />
        <input type="hidden" name="view" value={world.user.portfolio_view} />
        <input type="hidden" name="regions" value={JSON.parse(world.user.regions).join(", ")} />
        <input type="hidden" name="sectors" value={JSON.parse(world.user.sectors).join(", ")} />
        {world.user.use_practice ? <input type="hidden" name="practice" value="on" /> : null}
        {world.user.use_real ? <input type="hidden" name="real" value="on" /> : null}
        <label className="field">Move threshold %<input name="alert_move" type="number" inputMode="decimal" min={0.5} max={20} step={0.5} defaultValue={Math.round(world.user.alert_move * 10000) / 100} /></label>
        <label className="field">Quiet from (hour)<input name="quiet_start" type="number" min={0} max={23} defaultValue={world.user.quiet_start} /></label>
        <label className="field">Quiet until (hour)<input name="quiet_end" type="number" min={0} max={23} defaultValue={world.user.quiet_end} /></label>
        <label className="row toggle-row"><input type="checkbox" name="notify_in_app" defaultChecked={Boolean(world.user.notify_in_app)} /> In the app</label>
        <label className="row toggle-row"><input type="checkbox" name="notify_push" defaultChecked={pushReady && Boolean(world.user.notify_push)} disabled={!pushReady} /> Phone notifications (web push){pushReady ? "" : " — not set up on this site yet"}</label>
        <label className="row toggle-row"><input type="checkbox" name="notify_email" defaultChecked={emailReady && Boolean(world.user.notify_email)} disabled={!emailReady} /> Email{emailReady ? "" : " — not set up on this site yet"}</label>
      </SaveForm>
      </details>
    </div>
  );
}
