import Link from "next/link";
import type { ReactNode } from "react";
import { Bell, BookOpen, Briefcase, Eye, LineChart, Newspaper, Settings } from "lucide-react";
import { logout } from "@/lib/actions";
import { Mark } from "./mark";
import { PRIMARY_NAV } from "@/lib/engine/routes";
import { HeaderSearch } from "./header-search";
import { PrimaryNavLinks, SubNav } from "./sub-nav";

const ICONS = {
  "/brief": Newspaper,
  "/markets": LineChart,
  "/portfolio": Briefcase,
  "/watchlist": Eye,
  "/learn": BookOpen,
} as const;

const NAV_ICONS = Object.fromEntries(Object.entries(ICONS).map(([href, Icon]) => [href, <Icon key={href} aria-hidden="true" />]));

export function Shell({
  path,
  name,
  unread,
  live = false,
  children,
}: {
  path: string;
  name: string;
  unread: number;
  live?: boolean;
  children: ReactNode;
}) {
    return (
    <div className={path.startsWith("/onboarding") ? "shell shell-onboarding" : "shell"}>
      <a className="skip" href="#content">Skip to content</a>
      <aside className="side">
        <Link href="/brief" className="brand" aria-label="Ticq home">
          <Mark />
          Ticq
        </Link>
        <nav className="nav" aria-label="Primary">
          <PrimaryNavLinks items={PRIMARY_NAV} serverPath={path} icons={NAV_ICONS} />
        </nav>
        <div className="foot">
          <Link href="/alerts"><Bell aria-hidden="true" /> Alerts{unread ? ` (${unread})` : ""}</Link>
          <Link href="/settings"><Settings aria-hidden="true" /> Settings</Link>
          <Link href="/about" className="foot-about">About Ticq</Link>
        </div>
      </aside>
      <div className="main">
        <header className="top">
          <Link href="/brief" className="brand mobile-brand" aria-label="Ticq home">
            <Mark size={24} />
            Ticq
          </Link>
          <HeaderSearch />
          <div className="row">
            <Link className="icon-link" href="/alerts" aria-label={`Alerts, ${unread} unread`}>
              <Bell aria-hidden="true" />
              {unread ? <span className="count">{unread}</span> : null}
            </Link>
            <details className="menu">
              <summary aria-label={`Account menu for ${name}`}>
                <span className="avatar">{name.slice(0, 1).toUpperCase()}</span>
              </summary>
              <div className="menu-pop">
                <p className="muted" style={{ padding: "8px 10px", margin: 0 }}>{name}</p>
                <Link href="/research">Research a stock</Link>
                <Link href="/settings">Settings</Link>
                <Link href="/alerts">Alerts</Link>
                <Link href="/about">About Ticq</Link>
                <form action={logout}><button type="submit">Sign out</button></form>
              </div>
            </details>
          </div>
        </header>
        <SubNav serverPath={path} />
        <div id="content">{children}</div>
        <p className="disclaimer" style={{ margin: "28px auto 0", maxWidth: "var(--content)" }}>
          {live ? "Quotes and headlines via Finnhub and the publishers named on each story; charts via Twelve Data; economy readings from FRED. Quotes can be delayed." : "Live data is unavailable right now, so some sections may be empty."}{" "}
          Dollar impacts are estimates. Ticq is for education, not financial advice or a recommendation to buy or sell.
        </p>
      </div>
      <nav className="mobile-nav" aria-label="Primary">
        <PrimaryNavLinks items={PRIMARY_NAV} serverPath={path} icons={NAV_ICONS} />
      </nav>
    </div>
  );
}
