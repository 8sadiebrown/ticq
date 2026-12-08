import { io } from "next/cache";
import { Suspense, type ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { PlayerProvider } from "@/components/client";
import { ThemeSync } from "@/components/controls";
import { Mark } from "@/components/mark";
import { Shell } from "@/components/shell";
import { finnhubEnabled } from "@/lib/finnhub/client";

function Splash() {
  return (
    <div className="splash" aria-busy="true" aria-live="polite">
      <Mark size={48} />
      <strong style={{ fontSize: 28, letterSpacing: "-0.04em" }}>Ticq</strong>
      <p className="muted" style={{ margin: 0 }}>Every move, explained.</p>
      <div className="skeleton h" />
      <div className="skeleton block" />
    </div>
  );
}

export default function MainLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<Splash />}>
      <Gate>{children}</Gate>
    </Suspense>
  );
}

async function Gate({ children }: { children: ReactNode }) {
  await io();
  const user = await currentUser();
  if (!user) redirect("/login");
  const headerList = await headers();
  const path = headerList.get("x-ticq-path") || headerList.get("x-pathname") || "";
  if (path && !user.onboarding_complete && !path.startsWith("/onboarding")) redirect("/onboarding");
  if (path && user.onboarding_complete && path.startsWith("/onboarding")) redirect("/brief");
  const unread = await all<{ n: number }>("select count(*) as n from notifications where user_id = ? and read = 0", [user.id]);
  return (
    <PlayerProvider>
      <ThemeSync theme={user.theme} />
      <Shell path={path} name={user.name} unread={Number(unread[0]?.n ?? 0)} live={finnhubEnabled()}>
        {children}
      </Shell>
    </PlayerProvider>
  );
}
