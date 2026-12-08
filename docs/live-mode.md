# Run Ticq locally with a Finnhub key

Clone the repo and install:

```bash
git clone https://github.com/8sadiebrown/ticq.git
cd ticq
npm install
```

Create `.env.local` in the project root. The Finnhub key is server-only. Do not put `NEXT_PUBLIC_` in front of it.

```bash
FINNHUB_API_KEY=your_free_tier_key
```

Start the app:

```bash
npm run dev
```

Open http://localhost:3000 and choose **Open the demo**. Quotes on the portfolio and watchlist, general headlines in the brief, company profiles, company news, filings, and earnings dates switch to Finnhub when the free endpoint responds. Earnings look about 90 days ahead. If that call succeeds and a name has no date in the window, the page says no date announced instead of showing a sample date. Charts, the markets snapshot, and the economic calendar stay labeled sample data. A 429 or a 403 falls back to that sample data instead of erroring the page.

Check the key once without printing it:

```bash
npm run smoke:live
```

`PASS` means the endpoint returned 200. `UNAVAILABLE` means Finnhub answered 403, which is expected for candles on the free plan. The script exits non-zero if quote, profile, or general news fail.
