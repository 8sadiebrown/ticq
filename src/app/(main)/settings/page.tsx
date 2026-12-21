import { Suspense } from "react";
import { logout, saveSettings, saveSubscriptions } from "@/lib/actions";
import { PAYWALLED_SOURCES, SUBSCRIPTION_NOTE } from "@/lib/subscriptions";
import { SettingsForm } from "@/components/settings-form";
import { REGIONS, SECTORS } from "@/lib/catalog";
import { GLOSSARY } from "@/lib/engine/glossary";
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
  return (
    <div data-narrow className="grid" style={{ maxWidth: 760 }}>
      <p className="kicker">Settings</p>
      <h1>Your Ticq</h1>
      <nav className="settings-jump" aria-label="Settings sections"><a className="pill" href="#s-notify">Notifications</a><a className="pill" href="#subscriptions">News subscriptions</a><a className="pill" href="#s-feed">Feed & interests</a><a className="pill" href="#s-portfolio">Portfolio</a><a className="pill" href="#delete-account">Account</a></nav>
      <section className="panel" id="subscriptions" aria-labelledby="subs-title">
        <h2 id="subs-title">News subscriptions</h2>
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
      <SettingsForm
        action={saveSettings}
        timezone={resolveTimeZone(world.user.timezone)}
        zones={[...COMMON_ZONES]}
        experience={world.user.experience}
        theme={world.user.theme}
        regions={JSON.parse(world.user.regions)}
        sectors={JSON.parse(world.user.sectors)}
        allRegions={[...REGIONS]}
        allSectors={[...SECTORS]}
        practice={Boolean(world.user.use_practice)}
        real={Boolean(world.user.use_real)}
        view={world.user.portfolio_view}
        alertMove={Math.round(world.user.alert_move * 10000) / 100}
        quietStart={world.user.quiet_start}
        quietEnd={world.user.quiet_end}
        notifyInApp={Boolean(world.user.notify_in_app)}
        notifyPush={Boolean(world.user.notify_push)}
        notifyEmail={Boolean(world.user.notify_email)}
        pushReady={Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)}
        emailReady={Boolean(process.env.RESEND_API_KEY)}
      />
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
