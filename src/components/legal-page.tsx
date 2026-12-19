import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { currentUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { PlayerProvider } from "@/components/client";
import { ThemeSync } from "@/components/controls";
import { Mark } from "@/components/mark";
import { Shell } from "@/components/shell";
import { finnhubEnabled } from "@/lib/finnhub/client";
import { LegalLinks } from "@/components/legal-links";

/** Shared frame for the public Privacy, Support and Terms pages: inside the app shell when signed in, plain otherwise (same as /about). */
export function LegalPage({ path, children }: { path: string; children: ReactNode }) {
  return (
    <Suspense fallback={<p className="muted" style={{ padding: 24 }}>Loading…</p>}>
      <Body path={path}>{children}</Body>
    </Suspense>
  );
}

async function Body({ path, children }: { path: string; children: ReactNode }) {
  const user = await currentUser().catch(() => null);
  const content = (
    <div className="about grid" data-narrow style={{ maxWidth: 720 }}>
      {children}
      <LegalLinks />
    </div>
  );
  if (user) {
    const unread = await all<{ n: number }>("select count(*) as n from notifications where user_id = ? and read = 0", [user.id]).catch(() => [{ n: 0 }]);
    return (
      <PlayerProvider>
        <ThemeSync theme={user.theme} />
        <Shell path={path} name={user.name} unread={Number(unread[0]?.n ?? 0)} live={finnhubEnabled()}>
          {content}
        </Shell>
      </PlayerProvider>
    );
  }
  return (
    <main className="about-public">
      <div className="about-public-inner">
        <Link href="/" className="logo-lockup" style={{ display: "inline-flex", alignItems: "center", gap: 10, textDecoration: "none", color: "inherit" }}>
          <Mark />
          <span className="serif" style={{ fontSize: 28 }}>Ticq</span>
        </Link>
        {content}
        <div className="row" style={{ marginTop: 8 }}>
          <Link className="pill" href="/login">Sign in</Link>
          <Link className="pill" href="/signup">Create an account</Link>
        </div>
      </div>
    </main>
  );
}

/** Public support email, set on the host (never committed). Empty when not configured. */
export function supportEmail(): string {
  const value = (process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : "";
}

export function ContactLine({ lead = "Questions?" }: { lead?: string }) {
  const email = supportEmail();
  if (email) {
    return <p className="about-p">{lead} Email <a href={`mailto:${email}`}>{email}</a>.</p>;
  }
  return <p className="about-p">{lead} A support email will be listed here soon. In the meantime, you can manage or delete your account from Settings in the app.</p>;
}
