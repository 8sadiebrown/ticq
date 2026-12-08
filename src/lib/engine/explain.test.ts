import { describe, expect, it } from "vitest";
import { COMPANIES } from "../catalog";
import { attributeDay, explainAlert, explainMetric, explainTickerMove, linkHeadline } from "./explain";

const banned = /\b(you should|guaranteed|buy this|sell this)\b/i;

describe("news links", () => {
  it("links a subway crime story to nothing", () => {
    const links = linkHeadline("Subway murder shocks the city. Police are searching for a suspect.", COMPANIES, { category: "general" });
    expect(links).toEqual([]);
  });

  it("links an OPEC supply cut to producers up and an airline down, indirectly", () => {
    const links = linkHeadline("OPEC cuts supply and crude prices jump.", COMPANIES);
    const xom = links.find((link) => link.ticker === "XOM");
    const cvx = links.find((link) => link.ticker === "CVX");
    const dal = links.find((link) => link.ticker === "DAL");
    expect(xom).toMatchObject({ kind: "indirect", direction: "positive" });
    expect(cvx).toMatchObject({ kind: "indirect", direction: "positive" });
    expect(dal).toMatchObject({ kind: "indirect", direction: "negative" });
    expect(dal?.line.toLowerCase()).toMatch(/fuel/);
    expect(xom?.line.toLowerCase()).toMatch(/sells oil/);
    expect(links.filter((link) => link.kind === "indirect").length).toBeLessThanOrEqual(4);
    for (const link of links) {
      expect(link.line).not.toMatch(banned);
      expect(link.line.toLowerCase()).not.toMatch(/named in the story/);
    }
  });

  it("links a Fed rates headline to JPM as indirect", () => {
    const links = linkHeadline("The Fed says rate cuts can wait and interest rates stay high.", COMPANIES);
    const jpm = links.find((link) => link.ticker === "JPM");
    expect(jpm?.kind).toBe("indirect");
    expect(jpm?.line.toLowerCase()).toMatch(/loans/);
    const nvda = links.find((link) => link.ticker === "NVDA");
    expect(nvda?.kind).toBe("indirect");
    expect(nvda?.line.toLowerCase()).toMatch(/future growth worth less/);
  });

  it("links a headline that names Apple as a direct AAPL hit", () => {
    const links = linkHeadline("Apple raises guidance for the holiday quarter.", COMPANIES);
    const apple = links.find((link) => link.ticker === "AAPL");
    expect(apple).toMatchObject({ kind: "direct" });
    expect(apple?.line.toLowerCase()).toMatch(/iphone/);
    expect(apple?.line.toLowerCase()).not.toMatch(/named in the story/);
  });

  it("does not treat apple pie as Apple", () => {
    expect(linkHeadline("apple pie recipe for the weekend.", COMPANIES)).toEqual([]);
  });

  it("does not indirect-link on a single incidental oil mention", () => {
    expect(linkHeadline("The lunch note mentioned oil once and nothing else.", COMPANIES)).toEqual([]);
  });
});

describe("explanations", () => {
  it("attributes every dollar and labels a move that fights the story", () => {
    const stories = [
      { headline: "OPEC cuts supply", takeaway: "Producers cut crude output and oil prices jump." },
      { headline: "The Fed says rate cuts can wait", takeaway: "Interest rates stay high." },
    ];
    const result = attributeDay(
      [
        { ticker: "JPM", name: "JPMorgan Chase", day: 9 },
        { ticker: "DAL", name: "Delta Air Lines", day: 9 },
        { ticker: "XOM", name: "Exxon Mobil", day: -10 },
      ],
      stories,
      COMPANIES,
    );
    expect(result.parts.reduce((sum, part) => sum + part.dollar, 0)).toBe(8);
    expect(result.line).toMatch(/\+\$8 today/);
    expect(result.line.toLowerCase()).toMatch(/despite the oil cut/);
    expect(result.line.toLowerCase()).not.toMatch(/named in the story/);
    const dal = explainTickerMove({
      ticker: "DAL",
      name: "Delta Air Lines",
      changePct: 0.01,
      day: 9,
      stories,
      companies: COMPANIES,
    });
    expect(dal.line.toLowerCase()).toMatch(/fuel/);
    expect(dal.line.toLowerCase()).toMatch(/moved opposite to what the story suggests/);
    expect(dal.line.toLowerCase()).not.toMatch(/named in the story/);
  });

  it("says when a price move has no driver", () => {
    const why = explainTickerMove({
      ticker: "KO",
      name: "Coca-Cola",
      changePct: 0.004,
      stories: [{ headline: "Subway murder shocks the city", takeaway: "Police are searching." }],
      companies: COMPANIES,
    });
    expect(why.line).toBe("No clear driver found today.");
    expect(why.meansForYou.toLowerCase()).not.toMatch(banned);
  });

  it("explains an alert and a metric without a trade instruction", () => {
    const alert = explainAlert("Ticq · new SEC filing · AAPL", "A sample 8-K landed for Apple.", "AAPL");
    expect(alert.line).toMatch(/filing/i);
    expect(alert.meansForYou).not.toMatch(banned);
    const pe = explainMetric("pe");
    expect(pe.line.toLowerCase()).toMatch(/can/);
    expect(pe.meansForYou).not.toMatch(banned);
  });
});
