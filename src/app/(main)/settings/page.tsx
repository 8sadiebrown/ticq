import { Suspense } from "react";
import { logout, saveSettings } from "@/lib/actions";
import { GLOSSARY } from "@/lib/engine/glossary";
import { brokerageOptions } from "@/lib/engine/providers";
import Link from "next/link";
import { pageWorld } from "@/lib/page-world";
import { COMMON_ZONES, resolveTimeZone } from "@/lib/engine/time";

export const metadata = { title: "Settings" };

export default function Page() {
  return <Suspense fallback={<p className="muted">Loading settings…</p>}><Body /></Suspense>;
}

async function Body() {
  const world = await pageWorld();
  const brokers = brokerageOptions(process.env);
  return (
    <div className="grid" style={{ maxWidth: 760 }}>
      <p className="kicker">Settings</p>
      <h1>Your Ticq</h1>
      <form className="panel grid" action={saveSettings}>
        <label className="field">Time zone<input name="timezone" list="tz-list" defaultValue={resolveTimeZone(world.user.timezone)} /></label>
        <datalist id="tz-list">{COMMON_ZONES.map((zone) => <option key={zone} value={zone} />)}</datalist>
        <label className="field">Experience, for suggestions only
          <select name="experience" defaultValue={world.user.experience}>
            <option value="new">New to this</option>
            <option value="learning">Learning</option>
            <option value="professional">I work in markets</option>
          </select>
        </label>
        <label className="field">Theme
          <select name="theme" defaultValue={world.user.theme === "light" || world.user.theme === "dark" ? world.user.theme : "system"} id="theme-select">
            <option value="system">Match system</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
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
        <input type="hidden" name="alert_move" value={world.user.alert_move * 100} />
        <input type="hidden" name="quiet_start" value={world.user.quiet_start} />
        <input type="hidden" name="quiet_end" value={world.user.quiet_end} />
        {world.user.notify_push ? <input type="hidden" name="notify_push" value="on" /> : null}
        {world.user.notify_email ? <input type="hidden" name="notify_email" value="on" /> : null}
        {world.user.notify_in_app ? <input type="hidden" name="notify_in_app" value="on" /> : null}
        <button className="btn" type="submit">Save</button>
      </form>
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
      <script dangerouslySetInnerHTML={{ __html: `document.getElementById("theme-select")?.addEventListener("change",function(e){var v=e.target.value;localStorage.setItem("ticq-theme",v);var d=v==="dark"||(v!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);});` }} />
    </div>
  );
}
