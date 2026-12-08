import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const out = path.resolve("docs/screenshots");
fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: "/usr/local/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

async function prep(page) {
  await page.goto("http://127.0.0.1:3000/login", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((el) => el.textContent.includes("demo") && Object.keys(el).some((key) => key.startsWith("__reactProps"))));
  await page.evaluate(() => [...document.querySelectorAll("button")].find((el) => el.textContent.includes("demo")).click());
  await page.waitForFunction(() => location.pathname.includes("brief") && document.querySelector("h1"));
}

async function theme(page, mode) {
  await page.evaluate((value) => {
    localStorage.setItem("ticq-theme", value);
    const dark = value === "dark" || (value !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  }, mode);
}

async function shot(page, name) {
  await new Promise((resolve) => setTimeout(resolve, 250));
  await page.screenshot({ path: path.join(out, name), fullPage: false });
  console.log(name);
}

const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
await prep(page);

for (const mode of ["dark", "light"]) {
  await theme(page, mode);
  await shot(page, `brief_desktop_${mode}.png`);
}

await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
for (const mode of ["dark", "light"]) {
  await theme(page, mode);
  await shot(page, `brief_phone_${mode}.png`);
}

await page.setViewport({ width: 1440, height: 900 });
await theme(page, "dark");
const routes = [
  ["/markets", "markets_desktop.png"],
  ["/portfolio", "portfolio_desktop.png"],
  ["/watchlist", "watchlist_desktop.png"],
  ["/learn", "learn_desktop.png"],
  ["/watchlist/DAL", "company_desktop.png"],
  ["/brief", "brief_for_story.png"],
];
for (const [url, name] of routes) {
  await page.goto(`http://127.0.0.1:3000${url}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("h1"));
  if (name !== "brief_for_story.png") await shot(page, name);
}
await page.evaluate(() => document.querySelector("article button")?.click());
await page.waitForSelector("[role=dialog]");
await shot(page, "story_desktop.png");
await page.keyboard.press("Escape");
await page.evaluate(() => document.querySelector(".sheet-back")?.click());
await page.evaluate(() => [...document.querySelectorAll("button")].find((el) => el.textContent.includes("Play brief"))?.click());
await page.waitForSelector(".player");
await shot(page, "player_mini_desktop.png");
await page.evaluate(() => document.querySelector(".player-main")?.click());
await page.waitForSelector(".player-full");
await shot(page, "player_full_desktop.png");

await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
for (const [url, name] of [
  ["/markets", "markets_phone.png"],
  ["/portfolio", "portfolio_phone.png"],
  ["/watchlist", "watchlist_phone.png"],
  ["/learn", "learn_phone.png"],
  ["/watchlist/AAPL", "company_phone.png"],
]) {
  await page.goto(`http://127.0.0.1:3000${url}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("h1"));
  await shot(page, name);
}

const fresh = await browser.newPage();
await fresh.setViewport({ width: 1280, height: 900 });
await fresh.goto("http://127.0.0.1:3000/signup", { waitUntil: "domcontentloaded" });
await fresh.waitForFunction(() => {
  const button = document.querySelector("button[type=submit]");
  return button && Object.keys(button).some((key) => key.startsWith("__reactProps"));
});
await fresh.locator("input[name=name]").fill("Casey Student");
await fresh.locator("input[name=email]").fill(`casey${Date.now()}@ticq.app`);
await fresh.locator("input[name=password]").fill("demo");
await fresh.evaluate(() => document.querySelector("button[type=submit]").click());
await fresh.waitForFunction(() => location.pathname.includes("onboarding"), { timeout: 20000 });
await shot(fresh, "onboarding_desktop.png");
await fresh.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
await shot(fresh, "onboarding_phone.png");
await browser.close();
