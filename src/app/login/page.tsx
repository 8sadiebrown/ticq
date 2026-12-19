import { Suspense } from "react";
import Link from "next/link";
import { demoLogin, login } from "@/lib/actions";
import { Mark } from "@/components/mark";
import { LegalLinks } from "@/components/legal-links";

export const metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; deleted?: string }> }) {
  return (
    <Suspense fallback={<p className="hero muted">Loading…</p>}>
      <LoginForm searchParams={searchParams} />
    </Suspense>
  );
}

async function LoginForm({ searchParams }: { searchParams: Promise<{ error?: string; deleted?: string }> }) {
  const query = await searchParams;
  return (
    <main className="hero">
      <Link href="/" className="logo-lockup"><Mark /><span className="serif" style={{ fontSize: 28 }}>Ticq</span></Link>
      <h1>Sign in</h1>
      <p className="muted">Every move, explained.</p>
      {query.error ? <p className="down">That email and password did not match.</p> : null}
      {query.deleted ? <p className="muted" role="status">Your account and its data have been deleted.</p> : null}
      <form className="panel grid" action={login} style={{ maxWidth: 420 }}>
        <label className="field">Email<input name="email" type="email" autoComplete="username" required defaultValue="demo@ticq.app" /></label>
        <label className="field">Password<input name="password" type="password" autoComplete="current-password" required defaultValue="demo" /></label>
        <button className="btn" type="submit">Continue</button>
      </form>
      <form action={demoLogin} style={{ marginTop: 12 }}><button className="btn-ghost" type="submit">Enter the demo as Alex Rivera</button></form>
      <p className="muted">New here? <Link href="/signup">Create an account</Link>. Demo password is demo.</p>
          <LegalLinks />
    </main>
  );
}
