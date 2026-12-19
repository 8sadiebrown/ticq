import Link from "next/link";

/** Small row of links to the public About, Privacy, Support and Terms pages. */
export function LegalLinks({ className = "legal-links" }: { className?: string }) {
  return (
    <nav className={className} aria-label="About, privacy, support and terms">
      <Link href="/about">About</Link>
      <Link href="/privacy">Privacy</Link>
      <Link href="/support">Support</Link>
      <Link href="/terms">Terms</Link>
    </nav>
  );
}
