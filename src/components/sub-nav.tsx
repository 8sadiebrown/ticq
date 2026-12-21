"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Section tabs (Portfolio, Markets, Learn). The shared layout does not re-render on client-side navigation,
 * so the current tab is read from the browser URL; the server-rendered path is only the fallback.
 */
export function SubNav({ items, serverPath }: { items: { href: string; label: string }[]; serverPath: string }) {
  const pathname = usePathname() || serverPath;
  const current = pathname.replace(/\/+$/, "") || "/";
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
