"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

type Item = { href: string; label: string };

const GROUPS: Record<string, Item[]> = {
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

const within = (path: string, root: string) => path === root || path.startsWith(root + "/");

export function sectionGroup(path: string): string {
  if (["/markets", "/research", "/charts", "/screener"].some((root) => within(path, root))) return "/markets";
  if (within(path, "/portfolio")) return "/portfolio";
  if (["/learn", "/quiz", "/interview", "/calculator"].some((root) => within(path, root))) return "/learn";
  return "";
}

/**
 * Section tabs (Portfolio, Markets, Learn). The shared layout does not re-render on client-side navigation,
 * so which section (and which tab) is current is read from the browser URL; the server path is only the fallback.
 */
export function SubNav({ serverPath }: { serverPath: string }) {
  const pathname = usePathname() || serverPath;
  const current = pathname.replace(/\/+$/, "") || "/";
  const items = GROUPS[sectionGroup(current)] ?? [];
  if (!items.length) return null;
  return (
    <nav className="sub" aria-label="Section">
      {items.map((item) => (
        <Link key={item.href} href={item.href} aria-current={current === item.href ? "page" : undefined}>
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/** Primary navigation links; the highlighted item follows the browser URL for the same reason as SubNav. */
export function PrimaryNavLinks({ items, serverPath, icons }: { items: readonly Item[]; serverPath: string; icons: Record<string, ReactNode> }) {
  const pathname = usePathname() || serverPath;
  return (
    <>
      {items.map((item) => (
        <Link key={item.href} href={item.href} aria-current={within(pathname, item.href) ? "page" : undefined}>
          {icons[item.href]}
          {item.label}
        </Link>
      ))}
    </>
  );
}
