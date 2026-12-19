import { Suspense } from "react";
import { logout, saveSettings, saveSubscriptions } from "@/lib/actions";
import { PAYWALLED_SOURCES, SUBSCRIPTION_NOTE } from "@/lib/subscriptions";
import { SaveForm, ThemeSelect } from "@/components/controls";
import { GLOSSARY } from "@/lib/engine/glossary";
import { brokerageOptions } from "@/lib/engine/providers";
import Link from "next/link";
import { pageWorld } from "@/lib/page-world";
import { COMMON_ZONES, resolveTimeZone } from "@/lib/engine/time";
import { DeleteAccountForm } from "@/components/delete-account";
import { LegalLinks } from "@/components/legal-links";

export const metadata = { title: "Settings" };

export default function Page({ searchParams }: { searchParams: Promise<{ saved?: string; delete?: string }> }) {
  return <Suspense fallback={<p className="muted">Loading settings…</p>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<{ saved?: string; delete?: string }> }) {
  const query = await searchParams;
  const world = await pageWorld();
  const brokers = brokerageOptions(process.env);
  return (
    <div data-narrow className="grid" style={{ maxWidth: 760 }}>
      <p className="kicker">Settings</p>
      <h1>Your Ticq</h1>
      <SaveForm action={saveSettings} label="Save">
        <label className="field">Time zone<input name="timezone" list="tz-list" defaultValue={resolveTimeZone(world.user.timezone)} /></label>
        <datalist id="tz-list">{COMMON_ZONES.map((zone) => <option key={zone} value={zone} />)}</datalist>
        <label className="field">Experience, for suggestions only
          <select name="experience" defaultValue={world.user.experience}>
            <option value="new">New to this</option>
            <option value="learning">Learning</option>
            <option value="professional">I work in markets</option>
          </select>
        </label>
        <ThemeSelect initial={world.user.theme} />
        <label className="field">Regions, comma separated<input name="regions" defaultValue={JSON.parse(world.user.regions).join(", ")} /></label>
        <label className="field">Sectors, comma separated<input name="sectors" defaultValue={JSON.parse(world.user.sectors).join(", ")} /></label>
        <label className="row"><input type="checkbox" name="practice" defaultChecked={Boolean(world.user.use_practice)} /> Keep a practice portfolio</label>
        <label className="row"><input type="checkbox" name="real" defaultChecked={Boolean(world.user.use_real)} /> Keep real holdings</label>
        <label className="field">Default view when both are on
          <select name="view" defaultValue={world.user.portfolio_view}>
            <option value="combined">Combined</option>
            <option value="practice">Practice</option>
            <option value="real">Real</option>
          </select>
        </label>
        <input type="hidden" name="alert_move" value={Math.round(world.user.alert_move * 10000) / 100} />
        <input type="hidden" name="quiet_start" value={world.user.quiet_start} />
        <input type="hidden" name="quiet_end" value={world.user.quiet_end} />
        {world.user.notify_push ? <input type="hidden" name="notify_push" value="on" /> : null}
        {world.user.notify_email ? <input type="hidden" name="notify_email" value="on" /> : null}
        {world.user.notify_in_app ? <input type="hidden" name="notify_in_app" value="on" /> : null}
      </SaveForm>
      <section className="panel" id="subscriptions" aria-labelledby="subs-title">
        <h2 id="subs-title">My subscriptions</h2>
        <p className="muted small" style={{ marginTop: 0 }}>Turn on the publications you pay for. Their headlines join your brief and company news with a &ldquo;You subscribe&rdquo; badge, and &ldquo;Read full article&rdquo; opens the publisher&apos;s page.</p>
        <form action={saveSubscriptions} className="grid">
          <div className="toggle-list">
            {PAYWALLED_SOURCES.map((source) => (
              <label key={source.id} className="toggle-row">
                <span>{source.name}</span>
                <input type="checkbox" name="source" value={source.id} defaultChecked={world.subscriptions.includes(source.id)} />
              </label>
            ))}
          </div>
          <p className="note-box">{SUBSCRIPTION_NOTE}</p>
          <div className="row">
            <button className="btn" type="submit">Save subscriptions</button>
            {query.saved === "subs" ? <span className="faint small" role="status">Saved</span> : null}
          </div>
        </form>
      </section>
      <section className="panel">
        <h2>Brokerage sync</h2>
        {brokers.map((broker) => (
          <p key={broker.id}>{broker.label}: {broker.configured ? "key detected" : "no key, the rest of Ticq still works"}</p>
        ))}
      </section>
      <section className="panel">
        <h2>Glossary</h2>
        <ul>
          {GLOSSARY.map((entry) => (
            <li key={entry.term}><strong>{entry.term}.</strong> {entry.definition} {entry.lessonSlug ? <Link href={`/learn/${entry.lessonSlug}`}>Lesson</Link> : null}</li>
          ))}
        </ul>
      </section>
      <form action={logout}><button className="btn-ghost" type="submit">Sign out</button></form>
      <section className="panel" id="delete-account" aria-labelledby="delete-title">
        <h2 id="delete-title">Delete account</h2>
        {world.user.id === "user_demo" ? (
          <p className="muted small" style={{ margin: 0 }}>The demo account is shared by everyone who tries Ticq, so it can&apos;t be deleted. Create your own account if you want one you can delete.</p>
        ) : (
          <>
            <p className="muted small" style={{ marginTop: 0 }}>Permanently deletes your account and everything saved with it: your profile and settings, watchlist, portfolios and transactions, alerts, and club membership. This can&apos;t be undone.</p>
            {query.delete === "confirm" ? <p className="down small" role="alert">Type DELETE exactly to confirm.</p> : null}
            {query.delete === "demo" ? <p className="down small" role="alert">The shared demo account can&apos;t be deleted.</p> : null}
            <DeleteAccountForm />
          </>
        )}
      </section>
      <LegalLinks />
    </div>
  );
}
