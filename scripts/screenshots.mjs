import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const outDir = path.resolve("docs/screenshots");
fs.mkdirSync(outDir, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: "/usr/local/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();

async function shot(name) {
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  console.log(file);
}

async function go(url) {
  await page.goto(`http://127.0.0.1:3000${url}`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => Boolean(document.querySelector("h1")) && !document.body.innerText.startsWith("Loading Ticq"), { timeout: 30000 });
  await new Promise((resolve) => setTimeout(resolve, 800));
}

await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
await page.goto("http://127.0.0.1:3000/login", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => document.body.innerText.includes("Enter the demo"));
await page.evaluate(() => [...document.querySelectorAll("button")].find((el) => el.textContent.includes("demo")).click());
await page.waitForFunction(() => document.body.innerText.includes("Your 7am Brief"), { timeout: 30000 });

const routes = [
  ["/brief", "brief"],
  ["/watchlist", "watchlist"],
  ["/watchlist/DAL", "company"],
  ["/markets", "markets"],
  ["/markets/calendar", "calendar"],
  ["/settings", "settings"],
  ["/learn", "learn"],
  ["/learn/what-is-a-stock", "lesson"],
  ["/interview", "interview"],
  ["/portfolio", "portfolio"],
  ["/alerts", "alerts"],
  ["/portfolio/insights", "insights"],
  ["/portfolio/earnings", "earnings"],
  ["/charts?ticker=NVDA", "chart"],
  ["/screener", "screener"],
  ["/portfolio/recap", "recap"],
  ["/portfolio/impact", "impact"],
  ["/portfolio/record", "record"],
  ["/calculator", "calculator"],
  ["/quiz", "quiz"],
];

for (const [url, name] of routes) {
  await go(url);
  await shot(`${name}_desktop`);
}

await go("/brief");
await page.waitForNetworkIdle({ idleTime: 800, timeout: 15000 }).catch(() => {});
const played = await page.evaluate(() => {
  const button = [...document.querySelectorAll("button")].find((el) => (el.textContent || "").includes("Play full brief"));
  if (!button) return "missing";
  button.click();
  return "clicked";
});
console.log("play", played);
await new Promise((resolve) => setTimeout(resolve, 600));
await shot("player_desktop");

await go("/brief");
await page.evaluate(() => [...document.querySelectorAll("button")].find((el) => el.textContent.trim() === "See details").click());
await new Promise((resolve) => setTimeout(resolve, 200));
await page.evaluate(() => {
  const button = [...document.querySelectorAll("button")].find((el) => el.textContent.includes("See the chain"));
  if (button) button.click();
});
await new Promise((resolve) => setTimeout(resolve, 200));
await shot("story_expanded_desktop");

await go("/portfolio");
await page.evaluate(() => [...document.querySelectorAll("button")].find((el) => el.textContent.trim() === "Practice").click());
await page.waitForFunction(() => document.body.innerText.includes("Practice portfolio"), { timeout: 20000 });
await shot("practice_desktop");

await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
for (const [url, name] of [
  ["/brief", "brief"],
  ["/watchlist", "watchlist"],
  ["/watchlist/AAPL", "company"],
  ["/markets", "markets"],
  ["/markets/calendar", "calendar"],
  ["/settings", "settings"],
  ["/learn", "learn"],
  ["/learn/interest-rates", "lesson"],
  ["/portfolio", "portfolio"],
  ["/portfolio/impact", "impact"],
  ["/alerts", "alerts"],
  ["/interview", "interview"],
]) {
  await go(url);
  await shot(`${name}_phone`);
}
await go("/brief");
await page.waitForNetworkIdle({ idleTime: 500, timeout: 15000 }).catch(() => {});
await page.evaluate(() => {
  const button = [...document.querySelectorAll("button")].find((el) => (el.textContent || "").includes("Play full brief"));
  if (button) button.click();
});
await new Promise((resolve) => setTimeout(resolve, 500));
await shot("player_phone");

const fresh = await browser.newPage();
await fresh.setViewport({ width: 1440, height: 900 });
await fresh.goto("http://127.0.0.1:3000/signup", { waitUntil: "domcontentloaded" });
await fresh.waitForSelector("input[name=name]");
await fresh.type("input[name=name]", "Casey Student");
await fresh.type("input[name=email]", `casey${Date.now()}@ticq.app`);
await fresh.type("input[name=password]", "demo");
await fresh.click("button[type=submit]");
await fresh.waitForFunction(() => document.body.innerText.includes("Welcome to Ticq"), { timeout: 30000 });
await fresh.screenshot({ path: path.join(outDir, "onboarding_desktop.png"), fullPage: true });
await fresh.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
await fresh.screenshot({ path: path.join(outDir, "onboarding_phone.png"), fullPage: true });

await browser.close();
