import fs from "node:fs";
import path from "node:path";

const secretNames = [
  "FINNHUB_API_KEY",
  "TWELVEDATA_API_KEY",
  "SEC_CONTACT_EMAIL",
  "FRED_API_KEY",
  "NEWSAPI_KEY",
  "POLYGON_API_KEY",
  "ALPHAVANTAGE_API_KEY",
  "LLM_API_KEY",
  "OPENAI_API_KEY",
  "TTS_API_KEY",
  "ELEVENLABS_API_KEY",
  "RESEND_API_KEY",
  "CRON_SECRET",
  "AUTH_SECRET",
  "DATABASE_AUTH_TOKEN",
  "VAPID_PRIVATE_KEY",
  "SNAPTRADE_CONSUMER_KEY",
  "PLAID_SECRET",
];

const staticDir = path.resolve(".next/static");
if (!fs.existsSync(staticDir)) {
  console.error("FAIL  .next/static is missing. Run npm run build before check:secrets.");
  process.exit(1);
}

const values = secretNames
  .map((name) => ({ name, value: process.env[name] }))
  .filter((item) => item.value && item.value.length >= 8);

function filesIn(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesIn(full));
    else if (/\.(js|css|html|json)$/.test(entry.name) && !entry.name.endsWith(".map")) out.push(full);
  }
  return out;
}

let failed = false;
for (const file of filesIn(staticDir)) {
  const text = fs.readFileSync(file, "utf8");
  for (const item of values) {
    if (text.includes(item.value)) {
      console.error(`FAIL  ${path.relative(process.cwd(), file)} contains the value of ${item.name}`);
      failed = true;
    }
  }
  if (text.includes("process.env.FINNHUB_API_KEY")) {
    console.error(`FAIL  ${path.relative(process.cwd(), file)} still references FINNHUB_API_KEY`);
    failed = true;
  }
}

if (failed) process.exit(1);
console.log(`PASS  client bundle does not contain ${values.length} server secret value(s)`);
