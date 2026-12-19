import Link from "next/link";
import { ContactLine, LegalPage } from "@/components/legal-page";

export const metadata = {
  title: "Terms",
  description: "Plain-English terms for using Ticq.",
};

export default function TermsPage() {
  return (
    <LegalPage path="/terms">
      <p className="kicker">Terms</p>
      <h1 style={{ marginBottom: 4 }}>Terms of Use</h1>
      <p className="muted small" style={{ margin: 0 }}>Last updated December 19, 2026</p>

      <p className="about-p">These terms are a plain-English agreement between you and Ticq. By using Ticq, you agree to them.</p>

      <h2 style={{ marginTop: 12, marginBottom: 0 }}>Educational only, not investment advice</h2>
      <p className="about-p">Ticq is educational. It is not investment, financial, tax or legal advice, and nothing in Ticq is a recommendation to buy, sell or hold any security. Market data can be delayed or contain errors. Make your own decisions, and talk to a qualified professional if you need advice.</p>

      <h2 style={{ marginTop: 12, marginBottom: 0 }}>Your account</h2>
      <p className="about-p">Keep your password private. You are responsible for what happens in your account. Please give accurate information when you sign up, and don&apos;t use Ticq for anything unlawful. You can delete your account at any time from Settings.</p>

      <h2 style={{ marginTop: 12, marginBottom: 0 }}>Practice portfolios and clubs</h2>
      <p className="about-p">Practice portfolios use pretend money. Club comparisons are for learning and fun, and are not a measure of real investment results.</p>

      <h2 style={{ marginTop: 12, marginBottom: 0 }}>Content from others</h2>
      <p className="about-p">Headlines, articles and filings come from publishers and public sources and belong to them. Summaries are generated automatically and may occasionally be incomplete or wrong, so check the original source for important details.</p>

      <h2 style={{ marginTop: 12, marginBottom: 0 }}>Availability</h2>
      <p className="about-p">Ticq is provided as is. It may change, pause or stop at times, and features may be added or removed.</p>

      <h2 style={{ marginTop: 12, marginBottom: 0 }}>Privacy</h2>
      <p className="about-p">How Ticq handles your information is explained in the <Link href="/privacy">Privacy Policy</Link>.</p>
      <ContactLine lead="Questions about these terms?" />
    </LegalPage>
  );
}
