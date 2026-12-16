import { Suspense } from "react";
import Link from "next/link";
import { currentUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { PlayerProvider } from "@/components/client";
import { ThemeSync } from "@/components/controls";
import { Mark } from "@/components/mark";
import { Shell } from "@/components/shell";
import { finnhubEnabled } from "@/lib/finnhub/client";
import { AboutContent } from "@/components/about-content";

export const metadata = {
  title: "About",
  description: `Ticq (pronounced "tick") is a market news app for people who are new to investing. Every market move is explained: what caused it, what effect it had, and what it means for you.`,
};

export default function AboutPage() {
  return (
    <Suspense fallback={<p className="muted" style={{ padding: 24 }}>Loading…</p>}>
      <AboutBody />
    </Suspense>
  );
}

async function AboutBody() {
  const user = await currentUser().catch(() => null);
  if (user) {
    const unread = await all<{ n: number }>("select count(*) as n from notifications where user_id = ? and read = 0", [user.id]).catch(() => [{ n: 0 }]);
    return (
      <PlayerProvider>
        <ThemeSync theme={user.theme} />
        <Shell path="/about" name={user.name} unread={Number(unread[0]?.n ?? 0)} live={finnhubEnabled()}>
          <AboutContent />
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
        <AboutContent />
        <div className="row" style={{ marginTop: 8 }}>
          <Link className="pill" href="/login">Sign in</Link>
          <Link className="pill" href="/signup">Create an account</Link>
        </div>
      </div>
    </main>
  );
}
