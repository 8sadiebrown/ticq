# Ticq

**Every move, explained.** Ticq is a market news app for beginners that tells you what moved your stocks, why, and what it means for you.

A tick is the smallest move a stock's price can make. Ticq explains what moves your stocks: a 7am brief in your time zone, a portfolio that can be practice money, real holdings, or both, and a news impact engine that draws the path from a headline to a position.

**Live demo: https://ticq.vercel.app** (tap **Open the demo**). Quotes and headlines are live from Finnhub; charts and the macro snapshot are sample data.

<p align="center">
  <img src="docs/screenshots/brief_phone_light.png" alt="Ticq 7am Brief on a phone" width="220">
  <img src="docs/screenshots/explain_brief_chip_phone.png" alt="A story with direct and indirect impact chips, expanded to a plain-English explanation" width="220">
  <img src="docs/screenshots/explain_portfolio_phone.png" alt="Portfolio holdings with a day-move attribution line" width="220">
</p>

## The idea: cause, then effect, then what it means for you

Most market apps show numbers and leave the "why" to you. In Ticq, every number, move, news link, and alert carries a short plain-English explanation in three beats:

1. **Cause.** What happened in the story or the market.
2. **Effect.** How that can reach a company or a holding.
3. **What it means for you.** The takeaway for your own watchlist or portfolio, including a reminder that it is a possible path, not a promise.

Each explanation is a one-line summary that opens with a tap into the detail, so beginners get the answer first and the mechanics second. Wording is deliberately hedged ("can", "often", "leans").

## Features

- **Your 7am Brief.** Generated for 7:00 in each user's IANA time zone, daylight saving included. Delivered in the app, with optional web push and email. Past briefs stay in an archive. You can read every story or listen to the full brief and a two-minute quick listen.
- **Progressive disclosure.** Every story, impact chain, insight, chart, and holding opens with a plain-English takeaway and a "what this means for you" line (loans, cards, savings, rent, gas, jobs). Factors, betas, and formulas are one tap away in the same component. Jargon has glossary tooltips that link to lessons. Experience level only changes suggestions, never navigation.
- **News impact engine.** Direct mentions, a relationship graph (suppliers, customers, competitors, peers, index membership), and factor betas estimated from return history (oil, rates, the dollar, and others) rather than a hardcoded oil beta. Each chain has direction, magnitude, confidence, horizon, and illustrated dollar exposure from position size. The brief ranks "Your portfolio today." An impact map draws story → factor or relationship → holding. Predictions are scored against later 1-day and 1-week returns.
- **One portfolio pipeline.** Practice ($10,000 fake money, simulated dividends, campus leaderboard) and real holdings (manual entry or CSV, optional SnapTrade or Plaid behind a provider interface) share P&L, allocation, insights, risk, earnings, dividends, charts, alerts, the brief, and the Sunday recap. Use one book or both. When both exist, switch among practice, real, and combined.
- **Markets.** Indexes, futures, yields, FX, oil, gold, bitcoin, a sector heatmap, and an economic calendar with prior versus consensus.
- **Research.** Watchlist search, company pages, candlesticks with moving average, RSI, and MACD, and a screener.
- **Learn.** Short lessons with audio and a quiz, a daily three-question quiz with streaks and badges, interview talking points, and a compound-growth illustration.
- **Alerts.** Price targets, percent moves, unusual volume, earnings, ratings, insider trades, filings, sentiment, and high-confidence news impact. In-app always; push and email respect quiet hours.
- **Installable PWA,** dark and light themes, keyboard access, and a standing "not financial advice" disclaimer.

Demo mode needs zero API keys. Sample figures are labeled in the UI.

## Tech stack

| Layer | What Ticq uses |
| --- | --- |
| App | Next.js (App Router), React, TypeScript, Tailwind CSS |
| Installable app | Progressive Web App (manifest, service worker, web push) |
| Database | SQLite locally, Turso (libSQL) in production |
| Market data and news | Finnhub (server-side only), plus optional providers listed below |
| Scheduling | Vercel Cron calling `/api/cron/tick` |
| Tests and checks | Vitest, ESLint, TypeScript, and a build check that fails if a server secret reaches the client bundle |

## How the explanation engine works

The "every move, explained" layer lives in [`src/lib/engine/explain.ts`](src/lib/engine/explain.ts) and is covered by tests in `explain.test.ts` and `engine.test.ts`.

- **Relevance gate.** A headline is scored for business relevance first (finance vocabulary, category, and source). Crime, sports, and entertainment stories are dropped before anything is linked to a stock.
- **Direct links.** If a story names a company or one of its products, it links straight to that ticker.
- **Indirect links through theme exposure.** If a story matches a theme such as oil, rates, chips, shipping, or the dollar, it links to companies whose exposure to that theme points the right way (for example, higher oil can lift an energy producer and squeeze an airline). Indirect links are ranked by strength and capped at four per story so the list stays readable.
- **Portfolio attribution that reconciles.** `attributeDay` groups a portfolio's day move by the story and theme behind each holding. The pieces add up to the displayed total, and when a group moves against what its story suggests, the app says so instead of forcing a neat story.

## Architecture

```mermaid
flowchart LR
  subgraph client [Browser]
    UI[Next.js UI]
    Speech[Web Speech API]
    Push[Web Push]
  end
  subgraph ticq [Ticq server]
    Cron["/api/cron/tick every 15 min"]
    Clock[Timezone windows]
    Impact[News impact engine]
    Books[Portfolio scope]
    Rank[Dedupe and rank]
    DB[(SQLite or Turso)]
  end
  subgraph optional [Optional keys]
    RSS[Public RSS]
    News[Finnhub NewsAPI Polygon]
    Mkt[Finnhub Polygon Alpha Vantage]
    LLM[OpenAI-compatible LLM]
    TTS[TTS]
    Mail[Resend]
    Broker[SnapTrade or Plaid]
  end
  Cron --> Clock --> Books
  Books --> Impact --> DB
  Cron --> Rank --> News
  Rank --> RSS
  Impact --> LLM
  UI --> DB
  UI --> Speech
  UI --> TTS
  Cron --> Push
  Cron --> Mail
  Books --> Broker
  Mkt --> DB
```

The impact engine is deterministic without a model. A configured LLM can rewrite chain wording. It cannot invent a dollar figure the rules did not compute. Factor betas are ordinary least squares of daily returns. Relationship hops use a seeded graph and decay by pass-through. Conflicting paths are labeled mixed and netted. Agreeing paths keep the larger estimate so dollars are not double counted.

Scheduling uses `Intl` and an IANA zone. The morning job is the local window 07:00–07:14. The weekly recap is Sunday 18:00–18:14. Half-hour zones such as Asia/Kolkata are included because the check is on local hour and minute, not on UTC hour zero. Vercel cron calls `/api/cron/tick` every 15 minutes. Production requires `CRON_SECRET`.

## Run it

```bash
git clone https://github.com/8sadiebrown/ticq.git
cd ticq
cp .env.example .env.local   # optional: every key is blank, so Ticq runs in demo mode
npm install
npm run dev
```

Open http://localhost:3000 and choose **Open the demo**. To use live Finnhub quotes and news, put a free-tier key in `.env.local` as `FINNHUB_API_KEY` (see [docs/live-mode.md](docs/live-mode.md)).

Demo account: `demo@ticq.app` / `demo`

Other commands: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`. `npm run db:reset` deletes the local database so the next boot reseeds it.

## Demo mode and optional keys

Keys are server-only. Do not add a `NEXT_PUBLIC_` prefix to `FINNHUB_API_KEY` or any other data, model, or speech key. The one exception is `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, which browsers need in order to subscribe to push. `npm run check:secrets` fails the build if a server secret value shows up in the client bundle. See [docs/live-mode.md](docs/live-mode.md) for the local Finnhub setup.

With only `FINNHUB_API_KEY` set, the free plan (about 60 calls a minute, shared by every user) changes these surfaces:

| Surface | With only the Finnhub free key |
| --- | --- |
| Portfolio and watchlist prices, and the company quote | Live `/quote`, cached about 45 seconds. A 429 or a bad symbol keeps the last cached quote, or the labeled sample price. |
| Brief headlines | Live general news, cached 5 minutes, marked Live. Sample stories stay underneath if you still want the scripted brief. |
| Company page profile, P/E, dividend yield | Live when `/stock/profile2` and `/stock/metric` respond. Cached 6 hours. |
| Company news and filings | Live `/company-news` and `/stock/filings` for the open symbol. A 403 leaves the sample list. |
| Earnings dates for names you hold or watch | Live `/calendar/earnings` about 90 days ahead, cached 6 hours. A name with no date in that window says “No date announced”. A failed call keeps the sample date. |
| Charts and indicators | Real history from Twelve Data when `TWELVEDATA_API_KEY` is set (Finnhub's free plan has no candles); otherwise "Chart unavailable". Never sample. |
| Index strip and US indexes | Live Finnhub quotes for index funds (SPY, QQQ, DIA, IWM), labeled "via SPY" and so on. |
| Economy readings (fed funds, 2- and 10-year yields, inflation, unemployment, mortgage rate) | Real from FRED when `FRED_API_KEY` is set, stored in the database and refreshed by the cron. |
| Other markets (international indexes, futures, FX, oil, gold, bitcoin, sectors) | Sample, labeled "Sample". |
| Economic calendar | Sample. |
| Impact betas, practice trades, the club, the track record, lessons, and audio | Sample or on-device. Keyword rules can attach a live headline to a holding. The dollar figure still uses the sample factor history. |

| Other keys | What they add |
| --- | --- |
| `NEWSAPI_KEY`, `POLYGON_API_KEY` | Reserved on the provider list. They are not required for the Finnhub path. |
| `LLM_API_KEY` or `OPENAI_API_KEY` | OpenAI-compatible rewrites (`LLM_BASE_URL`, `LLM_MODEL`). Without them, wording stays rules-based. |
| `TTS_API_KEY` | Cached speech. Otherwise the player uses the browser voice. |
| `VAPID_*` | Web push. Titles are Ticq. |
| `RESEND_API_KEY` and `EMAIL_FROM` | Email. Subject: Your Ticq 7am Brief. Sender name: Ticq. |
| `SNAPTRADE_*` or `PLAID_*` | Brokerage sync is marked configured. CSV import does not need them. |
| `DATABASE_URL` starting with `libsql:` or `https:` | Turso instead of the local SQLite file. `DATABASE_AUTH_TOKEN` is the token. |

`RSS_ENABLED=false` turns off public feeds. `EDGAR_USER_AGENT` is the contact string for SEC requests.

Check a key without printing it:

```bash
npm run smoke:live
```

## Deploy

Host the Next.js app on Vercel and the database on Turso. The local SQLite file does not persist on serverless disks.

Import this repository (`https://github.com/8sadiebrown/ticq`, default branch `main`) into Vercel. Create a Turso database, then set these variables on the Vercel project. `FINNHUB_API_KEY` is server-only: do not add a `NEXT_PUBLIC_` prefix.

| Variable | Required | What it is |
| --- | --- | --- |
| `FINNHUB_API_KEY` | For live quotes and news | Finnhub token. Read only on the server. |
| `TWELVEDATA_API_KEY` | For real charts | Twelve Data key (free Basic: 8 credits a minute, 800 a day; personal or internal use only). Read only on the server. |
| `FRED_API_KEY` | For economy readings | FRED API key. Read only on the server. |
| `DATABASE_URL` | Yes, in production | Turso URL (`libsql:` or `https:`). |
| `DATABASE_AUTH_TOKEN` | Yes, with Turso | Turso auth token. |
| `AUTH_SECRET` | Yes, in production | Signs the session cookie. |
| `CRON_SECRET` | Yes, in production | Bearer token for `GET /api/cron/tick`. |

`vercel.json` currently asks Vercel to call `/api/cron/tick` once a day (11:00 UTC), which the free Hobby plan allows. The app is built for a tick every 15 minutes; that schedule (`*/15 * * * *`) needs a paid Vercel plan. The Hobby plan only runs Cron once a day, so `*/15 * * * *` will not fire there. On Hobby, use a free external scheduler (for example [cron-job.org](https://cron-job.org)) to `GET https://<your-app>/api/cron/tick` every 15 minutes with the header `Authorization: Bearer <CRON_SECRET>`. The route rejects the call when that header does not match.

Push, email, and other optional keys are in the table above. The app still boots without them.

## Screenshots

Captured from the local demo, which uses labeled sample data unless a Finnhub key is set. Each phone capture below shows the app explaining a number or a link in place.

| 7am Brief | Story impact chips, expanded | Portfolio day attribution |
| --- | --- | --- |
| <img src="docs/screenshots/brief_phone_light.png" width="220" alt="7am Brief"> | <img src="docs/screenshots/explain_brief_chip_phone.png" width="220" alt="Story with direct and indirect impact chips"> | <img src="docs/screenshots/explain_portfolio_phone.png" width="220" alt="Portfolio holdings and attribution"> |

| Alert with a reason | Company page | Watchlist |
| --- | --- | --- |
| <img src="docs/screenshots/explain_alert_phone.png" width="220" alt="Alerts that explain why they fired"> | <img src="docs/screenshots/explain_aapl_phone.png" width="220" alt="Company page explaining a price move"> | <img src="docs/screenshots/watchlist_phone.png" width="220" alt="Watchlist with plain-English company blurbs"> |

More phone and desktop captures are in [`docs/screenshots/`](docs/screenshots/).

## Not financial advice

Ticq is an educational project. It is for education and information. It is not financial, investment, tax, or legal advice. Nothing in the product is a recommendation to buy or sell a security. Impact figures, practice results, and the calculator are illustrations, not guarantees.

## About

### About Ticq

Ticq (pronounced "tick") is a market news app for people who are new to investing. Most finance apps tell you what happened. Ticq tells you why it matters to you. Every market move is explained in three steps: what caused it, what effect it had, and what it means for you and the stocks you own.

Each morning Ticq puts together a short brief from real market news, which you can listen to or read. It also tracks live prices, charts and economic data, and it pulls companies' SEC filings and summarizes them in plain English, with tips on what to look for before you invest. When you add your portfolio, the news gets personalized to what you actually own.

### About the author

Ticq was designed and built by Sadie Brown, a student at Emory University. The idea came from her economics professor's "Ripped from the Headlines" assignments, which pair real news stories with micro and macro questions and show how what's in the news connects to the economy and to your own money. Ticq brings that same habit to investing. It runs on Next.js and TypeScript, pulls real data from Finnhub, Twelve Data, FRED and the SEC, and uses AI to write plain-English summaries that keep the real numbers.

## Author

Built by Sadie Brown ([@8sadiebrown](https://github.com/8sadiebrown)).
