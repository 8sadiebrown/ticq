import { describe, expect, it } from "vitest";
import { bestMatches, composeSummary, ledeFragment, MAX_SUMMARY_WORDS, parseNewsRss, sentences, summaryFromPage, weakSummary } from "./extract";
import { findSummary, type FetchLike } from "./fetcher";
import { rankForBrief } from "./rank";
import { composeSummary as compose } from "./extract";

function withSampleSummaries<T extends { headline: string }>(stories: T[]): T[] {
  return stories.map((story) => {
    const row = story as T & { summary?: string; detail?: string };
    if (row.summary || !row.detail) return story;
    const summary = compose(row.headline, [row.detail]);
    return summary ? { ...story, summary } : story;
  });
}
import { storySummary } from "../finnhub/merge";

const ARTICLE = `<html><head>
<meta property="og:title" content="Oil settles down almost 2% on mixed supply outlook">
<meta property="og:description" content="By Jane Doe HOUSTON, Dec 7 (Reuters) - Oil prices settled almost 2% lower on Monday after a choppy session, as the market weighed">
</head><body>
<article><p>Related: Something else entirely happened somewhere else today in a long sentence here.</p></article>
<article>
<figure><p>FILE PHOTO: An oil pump jack is seen in Texas, US, September 28, 2026. REUTERS/Someone</p></figure>
<p>HOUSTON, Dec 7 (Reuters) - Oil prices settled almost 2% lower on Monday after a choppy session on a mixed supply outlook.</p>
<p>Brent crude futures settled down $1.74, or 1.9%, at $89.89 a barrel. U.S. West Texas Intermediate crude fell $1.56 to $81.59.</p>
<p>Sign up for our newsletter to get the latest energy news every morning in your inbox.</p>
<p>Analysts said traders were weighing new export disruptions against signs of rising inventories in the United States.</p>
</article></body></html>`;

describe("summary extraction", () => {
  it("builds 2–4 factual sentences from the article, skipping captions, datelines and promos", () => {
    const summary = summaryFromPage("Oil settles down almost 2% on mixed supply outlook", ARTICLE);
    expect(summary.startsWith("Oil prices settled almost 2% lower on Monday")).toBe(true);
    expect(summary).toContain("Brent crude futures settled down $1.74");
    expect(summary).not.toMatch(/Reuters|FILE PHOTO|newsletter|Something else/);
    const count = sentences(summary).length;
    expect(count).toBeGreaterThanOrEqual(2);
    expect(count).toBeLessThanOrEqual(4);
    expect(summary.split(/\s+/).length).toBeLessThanOrEqual(MAX_SUMMARY_WORDS);
  });

  it("never turns a headline into a summary", () => {
    expect(composeSummary("Fed holds rates steady", ["Fed holds rates steady."])).toBe("");
    expect(composeSummary("Fed holds rates steady", [""])).toBe("");
  });

  it("flags missing, repeated and teaser summaries as weak", () => {
    expect(weakSummary("Dollar eases before Fed", "Dollar eases before Fed  Reuters", "Reuters")).toBe(true);
    expect(weakSummary("Is Apple the new Coca-Cola?", "Apple as the safehaven trade.")).toBe(true);
    expect(weakSummary("Oil falls", "Oil prices fell 2% on Monday as traders weighed rising US inventories against new export disruptions in the Gulf.")).toBe(false);
  });

  it("keeps a cut-off lede honest with an ellipsis", () => {
    const lede = ledeFragment("By A Writer BEIJING, Dec 8 (Reuters) - China's trade surplus swelled to $1.16 trillion, a record for the 11-month period, as exporters shipped more AI servers to ...");
    expect(lede).toBe("China's trade surplus swelled to $1.16 trillion, a record for the 11-month period…");
  });

  it("reads a news-search feed and matches the same story", () => {
    const xml = `<rss><channel><item><title>Oil settles down almost 2% on mixed supply outlook</title><link>http://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2ffinance.yahoo.com%2fnews%2foil.html&amp;c=1</link><description>Oil prices settled lower.</description><News:Source>Reuters on MSN</News:Source></item>
    <item><title>Gold rises on weaker dollar</title><link>https://example.org/gold</link><description>x</description></item></channel></rss>`;
    const hits = parseNewsRss(xml);
    expect(hits[0].url).toBe("https://finance.yahoo.com/news/oil.html");
    expect(bestMatches("Oil settles down almost 2% on mixed supply outlook", hits).map((hit) => hit.url)).toEqual(["https://finance.yahoo.com/news/oil.html"]);
  });
});

describe("summary fetcher", () => {
  it("goes around a blocked publisher to a free copy of the same story", async () => {
    const calls: string[] = [];
    const fake: FetchLike = async (url) => {
      calls.push(url);
      if (url.includes("bing.com/news/search")) {
        return new Response(`<rss><item><title>Oil settles down almost 2% on mixed supply outlook</title><link>https://finance.yahoo.com/news/oil.html</link><description>d</description></item></rss>`);
      }
      if (url.includes("finance.yahoo.com")) return new Response(ARTICLE);
      return new Response("blocked", { status: 401 });
    };
    const result = await findSummary({ url: "https://www.reuters.com/business/energy/oil", headline: "Oil settles down almost 2% on mixed supply outlook" }, fake);
    expect(calls.some((url) => url.includes("reuters.com"))).toBe(false); // known blocker is not hit
    expect(result.via).toBe("search");
    expect(result.from).toBe("finance.yahoo.com");
    expect(result.summary).toContain("Oil prices settled almost 2% lower");
  });

  it("returns nothing (not an invented line) when every source fails", async () => {
    const fake: FetchLike = async () => new Response("", { status: 403 });
    const result = await findSummary({ url: "https://example.org/a", headline: "Something happened" }, fake);
    expect(result).toMatchObject({ summary: "", via: "none", originalStatus: "403" });
  });
});

describe("summaries in the brief", () => {
  it("uses the feed summary when real, else the extracted one, else nothing", () => {
    const base = { id: "fh-1", headline: "Oil falls - Reuters", source: "Reuters" };
    expect(storySummary({ ...base, summary: "Oil falls  Reuters" })).toBe("");
    expect(storySummary({ ...base, summary: "Oil falls  Reuters" }, { "fh-1": "Oil prices fell 2% on Monday as traders weighed rising inventories." })).toContain("Oil prices fell");
    expect(storySummary({ ...base, summary: "Oil prices fell 2% on Monday as traders weighed rising US inventories against new export disruptions." })).toContain("Oil prices fell 2%");
  });

  it("prefers the version of a story that has a summary", () => {
    const stories = [
      { id: "a", headline: "Oil settles down almost 2% on mixed supply outlook", summary: "", impactScore: 60 },
      { id: "b", headline: "Oil settles down almost 2% on a mixed supply outlook", summary: "Oil prices settled almost 2% lower on Monday.", impactScore: 50 },
      { id: "c", headline: "Fed official says rate cuts can wait", summary: "", impactScore: 40 },
    ];
    expect(rankForBrief(stories, new Map(), 5).map((story) => story.id)).toEqual(["b", "c"]);
  });

  it("gives sample stories a summary from their written detail", () => {
    const [story] = withSampleSummaries([{ headline: "OPEC+ surprises", detail: "Delegates described the cut as insurance against a soft patch in demand. Brent rose in overnight trading." }]);
    expect((story as { summary?: string }).summary).toBe("Delegates described the cut as insurance against a soft patch in demand. Brent rose in overnight trading.");
  });
});

import { cleanSubscriptions, paywalledSourceOf, parseSourceFeed, PAYWALLED_SOURCES, teaserSummary } from "../subscriptions";

describe("paywalled sources", () => {
  it("reads a publisher RSS feed: headline, teaser, link on the publisher's site only", () => {
    const wsj = PAYWALLED_SOURCES.find((source) => source.id === "wsj")!;
    const xml = `<rss><channel>
      <item><title><![CDATA[Nvidia Slumps as Chip Stocks Retreat]]></title><link>https://www.wsj.com/finance/stocks/nvidia-slumps-123</link>
        <description><![CDATA[Shares of the chip maker fell 4% on Monday after a report that a large customer is shifting orders to a rival supplier.]]></description>
        <pubDate>Mon, 07 Dec 2026 15:00:00 GMT</pubDate></item>
      <item><title>Elsewhere</title><link>https://example.com/x</link><description>no</description></item>
    </channel></rss>`;
    const items = parseSourceFeed(xml, wsj, new Date("2026-12-08T00:00:00Z"));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ source: "wsj", sourceName: "The Wall Street Journal", url: "https://www.wsj.com/finance/stocks/nvidia-slumps-123", publishedAt: "2026-12-07T15:00:00.000Z" });
    expect(items[0].summary).toContain("fell 4% on Monday");
  });

  it("never turns a teaser that repeats the headline into a summary", () => {
    expect(teaserSummary("Oil rises after OPEC cut", "Oil rises after OPEC cut")).toBe("");
  });

  it("maps article URLs to their publisher and keeps only known ids", () => {
    expect(paywalledSourceOf("https://www.bloomberg.com/news/articles/x")?.id).toBe("bloomberg");
    expect(paywalledSourceOf("https://finance.yahoo.com/news/x")).toBeUndefined();
    expect(cleanSubscriptions(["wsj", "nope", "wsj", "ft"])).toEqual(["wsj", "ft"]);
  });
});

import { directLink, needsResolve, pickArticle, resolveArticleUrl } from "./links";
import { callGemini, geminiEnabled, geminiModel, groundedRewrite, importantFigures, keepsFigures, rewriteRequest } from "./gemini";

describe("real article links", () => {
  it("treats Finnhub and Google News links as redirects to resolve, publisher links as direct", () => {
    expect(needsResolve("https://finnhub.io/api/news?id=abc")).toBe(true);
    expect(needsResolve("https://news.google.com/rss/articles/CBMi123")).toBe(true);
    expect(directLink("https://www.cnbc.com/2026/12/07/x.html")).toBe("https://www.cnbc.com/2026/12/07/x.html");
    expect(directLink("https://news.google.com/rss/articles/CBMi123")).toBeNull();
  });

  it("prefers the publisher's own copy, then a clean free copy", () => {
    const headline = "China's trade surplus hits record $1.16 trillion as AI demand powers exports";
    const hits = [
      { title: headline, url: "https://www.msn.com/en-us/money/x", description: "", source: "" },
      { title: headline, url: "https://finance.yahoo.com/news/x", description: "", source: "" },
    ];
    expect(pickArticle(headline, "Reuters", hits)).toEqual({ url: "https://finance.yahoo.com/news/x", via: "copy" });
    expect(pickArticle(headline, "Reuters", [...hits, { title: headline, url: "https://www.reuters.com/world/china/x", description: "", source: "" }])).toEqual({ url: "https://www.reuters.com/world/china/x", via: "publisher" });
    expect(pickArticle(headline, "Reuters", [{ title: "Oil settles mixed", url: "https://finance.yahoo.com/y", description: "", source: "" }])).toBeNull();
  });

  it("follows a Finnhub redirect to the publisher, even when the publisher answers bots with 403", async () => {
    const fetcher: FetchLike = async () => ({ url: "https://seekingalpha.com/article/1-x", status: 403, ok: false, body: null }) as unknown as Response;
    const result = await resolveArticleUrl({ url: "https://finnhub.io/api/news?id=1", headline: "X", source: "SeekingAlpha" }, fetcher);
    expect(result).toMatchObject({ articleUrl: "https://seekingalpha.com/article/1-x", via: "redirect" });
  });

  it("returns no link (so the button hides) when nothing matches a Google News story", async () => {
    const fetcher: FetchLike = async () => new Response("<rss><channel></channel></rss>", { status: 200 });
    const result = await resolveArticleUrl({ url: "https://news.google.com/rss/articles/CBMi1", headline: "Something unfindable happened today", source: "Reuters" }, fetcher);
    expect(result.articleUrl).toBeNull();
  });
});

describe("Gemini rewrite", () => {
  const input = { id: "s1", headline: "China's trade surplus hits record", text: "China's trade surplus swelled to $1.16 trillion, a record for the 11-month period, as exports of AI-related hardware jumped, customs data showed on Monday." };

  it("is off without GEMINI_API_KEY and uses the documented Flash-Lite model by default", () => {
    expect(geminiEnabled({})).toBe(false);
    expect(geminiEnabled({ GEMINI_API_KEY: "k" })).toBe(true);
    expect(geminiModel({})).toBe("gemini-3.5-flash-lite");
    expect(geminiModel({ GEMINI_MODEL: "gemini-3.1-flash-lite" })).toBe("gemini-3.1-flash-lite");
  });

  it("accepts a grounded rewrite and rejects invented numbers or names", () => {
    expect(groundedRewrite(input, "China's trade surplus reached a record $1.16 trillion over 11 months. Exports of AI-related hardware jumped, customs data showed on Monday.")).toContain("$1.16 trillion");
    expect(groundedRewrite(input, "China's trade surplus reached $1.3 trillion. Exports of AI hardware jumped on Monday, customs data showed.")).toBe("");
    expect(groundedRewrite(input, "China's trade surplus hit a record, Goldman Sachs said. Exports of AI hardware jumped, customs data showed on Monday.")).toBe("");
  });

  it("sends the key in a header and reads the JSON answer; reports the retry hint on a rate limit", async () => {
    let seen: RequestInit | undefined;
    let seenUrl = "";
    const ok: FetchLike = async (url, init) => {
      seen = init;
      seenUrl = url;
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify([{ id: "s1", summary: "x" }]) }] } }] }), { status: 200 });
    };
    const done = await callGemini([input], { apiKey: "secret", model: "gemini-3.5-flash-lite", fetcher: ok });
    expect(done).toMatchObject({ ok: true, outputs: [{ id: "s1", summary: "x" }] });
    expect(seenUrl).not.toContain("secret");
    expect((seen?.headers as Record<string, string>)["x-goog-api-key"]).toBe("secret");
    const limited: FetchLike = async () => new Response(JSON.stringify({ error: { message: "quota", details: [{ retryDelay: "17s" }] } }), { status: 429 });
    expect(await callGemini([input], { apiKey: "k", model: "m", fetcher: limited })).toMatchObject({ ok: false, status: 429, retryAfterMs: 17000 });
  });
  const oil = {
    id: "oil",
    headline: "Oil settles down almost 2% on mixed supply outlook",
    text: "Oil prices settled almost 2% lower on Monday after a choppy session on a mixed supply outlook, as the global oil market remained on course to return to a surplus soon despite continuing attacks on tankers in the Middle East. Brent crude futures settled down $1.74, or 1.9%, at $89.89 a barrel. US West Texas Intermediate crude fell $1.56, or 1.88%, to $81.59 a barrel.",
  };

  it("finds the prices, percentages and money amounts in a source, in reading order", () => {
    expect(importantFigures(`${oil.headline} ${oil.text}`)).toEqual(["2%", "$1.74", "1.9%", "$89.89", "$1.56", "1.88%", "$81.59"]);
    expect(importantFigures("Nvidia boosts its donation from $5 million to $25 million in late 2025")).toEqual(["$5m", "$25m"]);
  });

  it("rejects a rewrite that drops the key prices, like the oil story losing Brent and WTI", () => {
    const dropped = "Oil prices settled nearly two percent lower following a choppy session. The decline occurred amid a mixed supply outlook while the global market remains on course to return to a surplus.";
    expect(keepsFigures(`${oil.headline} ${oil.text}`, dropped)).toBe(false);
    expect(groundedRewrite(oil, dropped)).toBe("");
    const kept = "Oil prices settled almost 2% lower after a choppy session amid a mixed supply outlook. Brent crude futures settled down $1.74, or 1.9%, at $89.89 a barrel, while US West Texas Intermediate crude fell $1.56, or 1.88%, to $81.59 a barrel.";
    expect(groundedRewrite(oil, kept)).toContain("$89.89");
    expect(groundedRewrite(oil, kept)).toContain("$81.59");
  });

  it("treats spelled-out figures as kept, and needs all figures when there are two or fewer", () => {
    expect(keepsFigures("Zumiez saw a 6% comparable-sales decline.", "Zumiez saw a six percent comparable-sales decline this quarter.")).toBe(true);
    expect(keepsFigures("Donation from $5 million to $25 million", "The donation increased from five million to twenty-five million dollars.")).toBe(true);
    expect(keepsFigures("Oracle shares crashed 18.3% in the past month.", "Oracle shares fell sharply in the past month on balance sheet concerns.")).toBe(false);
    expect(keepsFigures("Rate steady at 4.85%. Cut priced at 65%, up from 50%.", "The rate stayed at 4.85%. A cut is priced at a 65% chance.")).toBe(true);
  });

  it("asks Gemini to keep figures as numerals", () => {
    const system = rewriteRequest([oil]).systemInstruction.parts[0].text;
    expect(system).toMatch(/Keep the key specifics/);
    expect(system).toMatch(/never spelled out/);
  });
});
