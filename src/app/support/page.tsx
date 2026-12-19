import Link from "next/link";
import { ContactLine, LegalPage } from "@/components/legal-page";

export const metadata = {
  title: "Support",
  description: "Answers to common questions about Ticq, and how to get help.",
};

const FAQ: [string, string][] = [
  ["What is Ticq?", "Ticq is a market news app for beginners. Every morning it puts together a short brief from real market news that explains what moved, why, and what it means for the stocks you follow or own. You can listen to it or read it."],
  ["How do I create an account?", "Tap Create an account on the home page, enter your name, email and a password, then follow the short setup. You can also try the shared demo first."],
  ["How do I add my portfolio?", "Open Portfolio and add a transaction for each stock you bought or sold. You can keep a practice portfolio, real holdings, or both."],
  ["Why can't I hear the brief on silent mode?", "Make sure your phone's volume is up. On iPhone, Ticq asks to play audio even on silent, but some devices still need the ringer switch turned off. You can always read the brief instead."],
  ["Where do the prices and news come from?", "Quotes and headlines come from Finnhub and the publishers named on each story, charts from Twelve Data, economic data from FRED, and filings from SEC EDGAR. Quotes can be delayed."],
  ["How do I delete my account?", "Go to Settings, scroll to Delete account, tap it, and type DELETE to confirm. Your account and everything saved with it are permanently deleted."],
  ["Is Ticq financial advice?", "No. Ticq is for learning. It explains the news and does not recommend buying or selling anything."],
];

export default function SupportPage() {
  return (
    <LegalPage path="/support">
      <p className="kicker">Support</p>
      <h1 style={{ marginBottom: 4 }}>Ticq Support</h1>
      <p className="about-p">Answers to common questions are below. If you can&apos;t find what you need, get in touch.</p>

      <h2 style={{ marginTop: 12, marginBottom: 0 }}>Contact</h2>
      <ContactLine lead="Need help or have feedback?" />

      <h2 style={{ marginTop: 12, marginBottom: 0 }}>Common questions</h2>
      {FAQ.map(([q, a]) => (
        <details key={q} className="more">
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
      <p className="about-p">You can also read the <Link href="/privacy">Privacy Policy</Link> and <Link href="/terms">Terms</Link>.</p>
    </LegalPage>
  );
}
