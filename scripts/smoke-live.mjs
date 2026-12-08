const key = process.env.FINNHUB_API_KEY;
if (!key) {
  console.error("FINNHUB_API_KEY is not set. Put it in .env.local (no NEXT_PUBLIC_ prefix) and run npm run smoke:live.");
  process.exit(1);
}

function iso(date) {
  return date.toISOString().slice(0, 10);
}

const today = new Date();
const weekAgo = new Date(today.getTime() - 7 * 86400000);
const ahead = new Date(today.getTime() + 14 * 86400000);
const from = iso(weekAgo);
const to = iso(today);
const future = iso(ahead);

const checks = [
  { name: "quote AAPL", path: "/quote?symbol=AAPL", core: true },
  { name: "profile AAPL", path: "/stock/profile2?symbol=AAPL", core: true },
  { name: "general news", path: "/news?category=general", core: true },
  { name: "company news AAPL", path: `/company-news?symbol=AAPL&from=${from}&to=${to}`, core: false },
  { name: "earnings calendar", path: `/calendar/earnings?from=${to}&to=${future}`, core: false },
  { name: "basic financials AAPL", path: "/stock/metric?symbol=AAPL&metric=all", core: false },
  { name: "filings AAPL", path: "/stock/filings?symbol=AAPL", core: false },
  { name: "candles AAPL", path: `/stock/candle?symbol=AAPL&resolution=D&from=${Math.floor(weekAgo.getTime() / 1000)}&to=${Math.floor(today.getTime() / 1000)}`, core: false },
];

let coreFailed = false;
for (const check of checks) {
  const url = `https://finnhub.io/api/v1${check.path}${check.path.includes("?") ? "&" : "?"}token=${encodeURIComponent(key)}`;
  let status = 0;
  try {
    const response = await fetch(url);
    status = response.status;
    await response.arrayBuffer();
  } catch {
    status = 0;
  }
  let label = "FAIL";
  if (status === 200) label = "PASS";
  else if (status === 403) label = "UNAVAILABLE";
  else if (status === 429) label = "RATE_LIMITED";
  if (check.core && label !== "PASS") coreFailed = true;
  if (!check.core && label === "FAIL") coreFailed = true;
  console.log(`${label.padEnd(14)} ${check.name}  HTTP ${status}`);
}

if (coreFailed) {
  console.error("Smoke failed. The key was not printed.");
  process.exit(1);
}
console.log("Smoke finished. Core Finnhub sources passed. UNAVAILABLE means the free plan does not include that endpoint.");
