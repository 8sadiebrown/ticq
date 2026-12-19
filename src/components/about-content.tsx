export const ABOUT_TICQ = [
  `Ticq (pronounced "tick") is a market news app for people who are new to investing. Most finance apps tell you what happened. Ticq tells you why it matters to you. Every market move is explained in three steps: what caused it, what effect it had, and what it means for you and the stocks you own.`,
  `Each morning Ticq puts together a short brief from real market news, which you can listen to or read. It also tracks live prices, charts and economic data, and it pulls companies' SEC filings and summarizes them in plain English, with tips on what to look for before you invest. When you add your portfolio, the news gets personalized to what you actually own.`,
];

export const ABOUT_AUTHOR = [
  `Ticq was designed and built by Sadie Brown, a student at Emory University. The idea came from her economics professor's "Ripped from the Headlines" assignments, which pair real news stories with micro and macro questions and show how what's in the news connects to the economy and to your own money. Ticq brings that same habit to investing. It runs on Next.js and TypeScript, pulls real data from Finnhub, Twelve Data, FRED and the SEC, and uses AI to write plain-English summaries that keep the real numbers.`,
];

import { LegalLinks } from "./legal-links";

export function AboutContent() {
  return (
    <div className="about grid" data-narrow style={{ maxWidth: 720 }}>
      <p className="kicker">About</p>
      <h1 style={{ marginBottom: 4 }}>About Ticq</h1>
      {ABOUT_TICQ.map((text) => (
        <p key={text.slice(0, 24)} className="about-p">{text}</p>
      ))}
      <h2 style={{ marginTop: 12, marginBottom: 0 }}>About the author</h2>
      {ABOUT_AUTHOR.map((text) => (
        <p key={text.slice(0, 24)} className="about-p">{text}</p>
      ))}
          <LegalLinks />
    </div>
  );
}
