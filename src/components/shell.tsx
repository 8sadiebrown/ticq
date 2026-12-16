import Link from "next/link";
import type { ReactNode } from "react";
import { Bell, BookOpen, Briefcase, Eye, LineChart, Newspaper, Settings } from "lucide-react";
import { logout } from "@/lib/actions";
import { Mark } from "./mark";
import { PRIMARY_NAV } from "@/lib/engine/routes";
import { HeaderSearch } from "./client";

const ICONS = {
  "/brief": Newspaper,
  "/markets": LineChart,
  "/portfolio": Briefcase,
  "/watchlist": Eye,
  "/learn": BookOpen,
} as const;

const GROUPS: Record<string, { href: string; label: string }[]> = {
  "/markets": [
    { href: "/markets", label: "Snapshot" },
    { href: "/research", label: "Research" },
    { href: "/markets/calendar", label: "Calendar" },
    { href: "/charts", label: "Charts" },
    { href: "/screener", label: "Screener" },
  ],
  "/portfolio": [
    { href: "/portfolio", label: "Holdings" },
    { href: "/portfolio/impact", label: "Impact" },
    { href: "/portfolio/insights", label: "Insights" },
    { href: "/portfolio/earnings", label: "Earnings" },
    { href: "/portfolio/dividends", label: "Dividends" },
    { href: "/portfolio/recap", label: "Recap" },
    { href: "/portfolio/record", label: "Record" },
  ],
  "/learn": [
    { href: "/learn", label: "Lessons" },
    { href: "/quiz", label: "Daily quiz" },
    { href: "/interview", label: "Interview prep" },
    { href: "/calculator", label: "Calculator" },
  ],
};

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
  const group = path.startsWith("/markets") || path.startsWith("/research") || path.startsWith("/charts") || path.startsWith("/screener")
    ? "/markets"
    : path.startsWith("/portfolio")
      ? "/portfolio"
      : path.startsWith("/learn") || path.startsWith("/quiz") || path.startsWith("/interview") || path.startsWith("/calculator")
        ? "/learn"
        : "";
  const sub = GROUPS[group] ?? [];
  return (
    <div className={path.startsWith("/onboarding") ? "shell shell-onboarding" : "shell"}>
      <a className="skip" href="#content">Skip to content</a>
      <aside className="side">
        <Link href="/brief" className="brand" aria-label="Ticq home">
          <Mark />
          Ticq
        </Link>
        <nav className="nav" aria-label="Primary">
          {PRIMARY_NAV.map((item) => {
            const Icon = ICONS[item.href as keyof typeof ICONS];
            return (
              <Link key={item.href} href={item.href} aria-current={path.startsWith(item.href) ? "page" : undefined}>
                <Icon aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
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
        {sub.length ? (
          <nav className="sub" aria-label="Section">
            {sub.map((item) => (
              <Link key={item.href} href={item.href} aria-current={path === item.href ? "page" : undefined}>{item.label}</Link>
            ))}
          </nav>
        ) : null}
        <div id="content">{children}</div>
        <p className="disclaimer" style={{ margin: "28px auto 0", maxWidth: "var(--content)" }}>
          {live ? "Quotes and headlines via Finnhub and the publishers named on each story; charts via Twelve Data; economy readings from FRED. Quotes can be delayed." : "Live data is unavailable right now, so some sections may be empty."}{" "}
          Dollar impacts are estimates. Ticq is for education, not financial advice or a recommendation to buy or sell.
        </p>
      </div>
      <nav className="mobile-nav" aria-label="Primary">
        {PRIMARY_NAV.map((item) => {
          const Icon = ICONS[item.href as keyof typeof ICONS];
          return (
            <Link key={item.href} href={item.href} aria-current={path.startsWith(item.href) ? "page" : undefined}>
              <Icon aria-hidden="true" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
