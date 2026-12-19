import Link from "next/link";
import { ContactLine, LegalPage } from "@/components/legal-page";

export const metadata = {
  title: "Privacy",
  description: "What Ticq collects, how it is used, who helps run it, and how to delete your account.",
};

export default function PrivacyPage() {
  return (
    <LegalPage path="/privacy">
      <p className="kicker">Privacy</p>
      <h1 style={{ marginBottom: 4 }}>Privacy Policy</h1>
      <p className="muted small" style={{ margin: 0 }}>Last updated December 19, 2026</p>

      <p className="about-p">Ticq is a market news app for people who are new to investing. This page explains what information Ticq keeps about you, why, and how you can delete it. Ticq does not sell your personal information and does not use it for advertising.</p>

      <h2 style={{ marginTop: 12, marginBottom: 0 }}>What Ticq collects</h2>
      <ul className="about-p legal-list">
        <li><strong>Account details:</strong> your name, your email address, and a scrambled (hashed) version of your password. Ticq never stores your password itself.</li>
        <li><strong>Preferences:</strong> your time zone, experience level, regions and sectors you follow, theme, portfolio view, alert settings, and which paywalled publishers you say you subscribe to. Ticq never asks for or stores your passwords for those publishers.</li>
        <li><strong>What you save:</strong> your watchlist, practice portfolio and real holdings, transactions (lots), alerts and in-app notifications, quiz progress, and saved daily briefs and weekly recaps.</li>
        <li><strong>Clubs:</strong> if you join an investing club, Ticq stores which club you belong to and your starting value for the club comparison.</li>
        <li><strong>Notifications:</strong> if you turn on push notifications, Ticq stores the notification token or subscription for your device or browser so it can send them.</li>
        <li><strong>Sign-in cookie:</strong> a cookie that keeps you signed in. It is needed for the app to work.</li>
        <li><strong>On your device:</strong> your theme choice is saved in your browser&apos;s local storage.</li>
      </ul>

      <h2 style={{ marginTop: 12, marginBottom: 0 }}>How it is used</h2>
      <p className="about-p">Only to run Ticq for you: signing you in, building your 7am Brief around your time zone and the stocks you follow or own, showing your portfolio and alerts, and keeping your settings. Market data requests to data providers use stock symbols, not your name or email.</p>

      <h2 style={{ marginTop: 12, marginBottom: 0 }}>Services that help run Ticq</h2>
      <p className="about-p">Ticq relies on these providers, and shares only what each one needs to do its job:</p>
      <ul className="about-p legal-list">
        <li><strong>Vercel</strong> hosts the app and stores the daily brief audio file.</li>
        <li><strong>Turso</strong> stores the app&apos;s database, including the account data listed above.</li>
        <li><strong>Finnhub</strong> and <strong>Twelve Data</strong> provide stock quotes, news headlines and price charts.</li>
        <li><strong>FRED</strong> (Federal Reserve Bank of St. Louis) provides economic data and release dates.</li>
        <li><strong>SEC EDGAR</strong> provides company filings and financial statements.</li>
        <li><strong>Google Gemini</strong> writes plain-English summaries of public news articles and company filings. It receives that public text, not your account details.</li>
        <li><strong>ElevenLabs</strong> turns the day&apos;s brief text into audio. It receives the brief script, not your account details.</li>
        <li><strong>Apple</strong> delivers push notifications to the Ticq iPhone app, when notifications are turned on there.</li>
      </ul>

      <h2 style={{ marginTop: 12, marginBottom: 0 }}>Keeping and deleting your data</h2>
      <p className="about-p">Your data is kept while you have an account. You can delete your account at any time in the app: go to <Link href="/settings">Settings</Link>, scroll to <strong>Delete account</strong>, and type DELETE to confirm. This permanently removes your account and everything saved with it, including your watchlist, portfolios and transactions, alerts, notifications, push tokens and club membership. It can&apos;t be undone.</p>
      <ContactLine lead="Questions about your data, or want help deleting it?" />

      <h2 style={{ marginTop: 12, marginBottom: 0 }}>Children</h2>
      <p className="about-p">Ticq is not directed at children under 13, and does not knowingly collect their personal information.</p>

      <h2 style={{ marginTop: 12, marginBottom: 0 }}>Changes</h2>
      <p className="about-p">If this policy changes, the updated version will be posted on this page.</p>
    </LegalPage>
  );
}
