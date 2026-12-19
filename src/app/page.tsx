import Link from "next/link";
import { demoLogin } from "@/lib/actions";
import { Mark } from "@/components/mark";
import { LegalLinks } from "@/components/legal-links";

export default function HomePage() {
  return (
    <div className="hero">
      <div className="logo-lockup">
        <Mark size={36} />
        <span className="serif" style={{ fontSize: 28 }}>Ticq</span>
      </div>
      <p className="kicker" style={{ marginTop: 28 }}>Your 7am Brief</p>
      <h1>Every move, explained.</h1>
      <p className="muted" style={{ fontSize: 20, maxWidth: 640 }}>
        A daily market brief you can read or hear, a portfolio that can be practice money, real holdings, or both, and a news impact map that shows how a story reaches the stocks you hold.
      </p>
      <div className="row" style={{ marginTop: 18 }}>
        <form action={demoLogin}><button className="btn" type="submit">Open the demo</button></form>
        <Link className="pill" href="/signup">Create an account</Link>
        <Link className="pill" href="/login">Sign in</Link>
      </div>
      <div className="grid cards" style={{ marginTop: 36 }}>
        {[
          ["The brief", "Plain English first. Factors, scores, and sources sit behind See details."],
          ["Your books", "Practice with $10,000, import real holdings, or keep both and switch views."],
          ["Impact", "Direct news, suppliers, and factor betas estimated from return history."],
        ].map(([title, copy]) => (
          <article key={title} className="card">
            <h2 style={{ fontSize: 26 }}>{title}</h2>
            <p className="muted">{copy}</p>
          </article>
        ))}
      </div>
      <p className="disclaimer" style={{ marginTop: 28 }}>
        <Link href="/about">About Ticq</Link>. Ticq is educational. It is not investment advice. A tick is the smallest move a stock price can make. Ticq explains the moves that matter to the stocks you follow.
      </p>
      <LegalLinks />
    </div>
  );
}
