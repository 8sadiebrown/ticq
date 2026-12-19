import { Suspense } from "react";
import Link from "next/link";
import { signup } from "@/lib/actions";
import { Mark } from "@/components/mark";
import { LegalLinks } from "@/components/legal-links";

export const metadata = { title: "Create account" };

export default function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  return (
    <Suspense fallback={<p className="hero muted">Loading…</p>}>
      <SignupForm searchParams={searchParams} />
    </Suspense>
  );
}

async function SignupForm({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const query = await searchParams;
  return (
    <main className="hero">
      <Link href="/" className="logo-lockup"><Mark /><span className="serif" style={{ fontSize: 28 }}>Ticq</span></Link>
      <h1>Create your Ticq</h1>
      {query.error ? <p className="down">Use a real email shape and a password of at least 4 characters. That email may already be registered.</p> : null}
      <form className="panel grid" action={signup} style={{ maxWidth: 420 }}>
        <label className="field">Name<input name="name" required /></label>
        <label className="field">Email<input name="email" type="email" required /></label>
        <label className="field">Password<input name="password" type="password" required minLength={4} /></label>
        <p className="faint small" style={{ margin: 0 }}>By creating an account, you agree to the <Link href="/terms">Terms</Link> and acknowledge the <Link href="/privacy">Privacy Policy</Link>.</p>
        <button className="btn" type="submit">Continue to setup</button>
      </form>
      <p className="muted"><Link href="/login">Already have an account</Link></p>
          <LegalLinks />
    </main>
  );
}
