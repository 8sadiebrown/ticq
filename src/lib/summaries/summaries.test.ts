import { describe, expect, it } from "vitest";
import { bestMatches, composeSummary, ledeFragment, MAX_SUMMARY_WORDS, parseNewsRss, sentences, summaryFromPage, weakSummary } from "./extract";
import { findSummary, type FetchLike } from "./fetcher";
import { rankForBrief } from "./rank";
import { withSampleSummaries } from "./sample";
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
