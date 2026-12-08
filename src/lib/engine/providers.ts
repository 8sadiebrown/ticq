export type Env = Record<string, string | undefined>;

export type ProviderStory = {
  headline: string;
  summary: string;
  url: string;
  source: string;
  sourceTier: number;
  publishedAt: string;
  tickers: string[];
};

export function newsProviderIds(env: Env): string[] {
  const ids: string[] = [];
  if (env.FINNHUB_API_KEY) ids.push("finnhub");
  if (env.NEWSAPI_KEY) ids.push("newsapi");
  if (env.POLYGON_API_KEY) ids.push("polygon");
  if (env.RSS_ENABLED !== "false") ids.push("rss");
  ids.push("demo");
  return ids;
}

export function marketProviderId(env: Env): string {
  if (env.FINNHUB_API_KEY) return "finnhub";
  if (env.POLYGON_API_KEY) return "polygon";
  if (env.ALPHAVANTAGE_API_KEY) return "alphavantage";
  return "demo";
}

export function brokerageOptions(env: Env): { id: string; label: string; configured: boolean }[] {
  return [
    {
      id: "snaptrade",
      label: "SnapTrade",
      configured: Boolean(env.SNAPTRADE_CLIENT_ID && env.SNAPTRADE_CONSUMER_KEY),
    },
    {
      id: "plaid",
      label: "Plaid",
      configured: Boolean(env.PLAID_CLIENT_ID && env.PLAID_SECRET),
    },
  ];
}

export function llmConfigured(env: Env): boolean {
  return Boolean(env.LLM_API_KEY || env.OPENAI_API_KEY);
}

/** True when ElevenLabs is set up and switched on. Without it the app reads the brief with the device voice. */
export function ttsConfigured(env: Env): boolean {
  return env.TTS_ENABLED === "true" && Boolean(env.ELEVENLABS_API_KEY);
}

export type Summary = {
  takeaway: string;
  detail: string;
  meansForYou: string;
  source: "llm" | "fallback";
};

export function fallbackSummary(input: { headline: string; summary?: string; category?: string }): Summary {
  const sentence = (input.summary || input.headline).split(/(?<=[.!?])\s/).slice(0, 2).join(" ");
  return {
    takeaway: sentence || input.headline,
    detail: input.summary || input.headline,
    meansForYou: meansForCategory(input.category),
    source: "fallback",
  };
}

function meansForCategory(category?: string): string {
  switch (category) {
    case "rates":
    case "central-banks":
      return "Rate news can show up later in savings yields, credit-card rates, and student-loan costs.";
    case "commodities":
      return "Oil and food headlines can show up at the gas pump and the grocery store.";
    case "earnings":
      return "A company's report can change how people talk about a brand you already use.";
    default:
      return "Markets news can touch prices, jobs, and the cost of borrowing, even when you do not own the company named.";
  }
}

export function parseSummaryJson(text: string): Omit<Summary, "source"> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    if (typeof parsed.takeaway !== "string" || typeof parsed.detail !== "string" || typeof parsed.meansForYou !== "string") {
      return null;
    }
    return { takeaway: parsed.takeaway, detail: parsed.detail, meansForYou: parsed.meansForYou };
  } catch {
    return null;
  }
}

export async function summarizeStory(
  input: { headline: string; summary?: string; category?: string },
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<Summary> {
  const fallback = fallbackSummary(input);
  const key = env.LLM_API_KEY || env.OPENAI_API_KEY;
  if (!key) return fallback;
  const base = (env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = env.LLM_MODEL || "gpt-4o-mini";
  try {
    const response = await fetchImpl(`${base}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content:
              "Return JSON with takeaway, detail, and meansForYou. meansForYou connects the story to everyday costs such as loans, cards, savings, rent, gas, or jobs. Do not give investment advice or guaranteed outcomes.",
          },
          { role: "user", content: `${input.headline}\n${input.summary ?? ""}` },
        ],
      }),
    });
    if (!response.ok) return fallback;
    const json = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const content = json.choices?.[0]?.message?.content ?? "";
    const parsed = parseSummaryJson(content);
    if (!parsed) return fallback;
    return { ...parsed, source: "llm" };
  } catch {
    return fallback;
  }
}

export type RssItem = { title: string; link: string; description: string; pubDate?: string };

export function parseRss(xml: string): RssItem[] {
  const items: RssItem[] = [];
  const blocks = xml.match(/<item[\s\S]*?<\/item>/gi) ?? [];
  for (const block of blocks) {
    const title = decode(tag(block, "title"));
    const link = decode(tag(block, "link"));
    const description = decode(tag(block, "description"));
    const pubDate = decode(tag(block, "pubDate"));
    if (title && link) items.push({ title, link, description, pubDate: pubDate || undefined });
  }
  return items;
}

function tag(block: string, name: string): string {
  const match = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, "i"));
  if (!match) return "";
  return match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
}

function decode(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

export function mapFinnhubNews(rows: unknown): ProviderStory[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const item = row as { headline?: unknown; summary?: unknown; url?: unknown; source?: unknown; datetime?: unknown; related?: unknown };
    if (typeof item.headline !== "string" || typeof item.url !== "string") return [];
    const related = typeof item.related === "string" ? item.related.split(",").map((t) => t.trim()).filter(Boolean) : [];
    return [
      {
        headline: item.headline,
        summary: typeof item.summary === "string" ? item.summary : item.headline,
        url: item.url,
        source: typeof item.source === "string" ? item.source : "Finnhub",
        sourceTier: 4,
        publishedAt: typeof item.datetime === "number" ? new Date(item.datetime * 1000).toISOString() : new Date().toISOString(),
        tickers: related,
      },
    ];
  });
}

export const RSS_FEEDS: { url: string; source: string; tier: number }[] = [
  { url: "https://www.federalreserve.gov/feeds/press_all.xml", source: "Federal Reserve", tier: 5 },
  { url: "https://www.sec.gov/news/pressreleases.rss", source: "SEC", tier: 5 },
  { url: "https://feeds.a.dj.com/rss/RSSMarketsMain.xml", source: "WSJ Markets", tier: 4 },
];
