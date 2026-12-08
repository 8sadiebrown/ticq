import type { Experience } from "./types";

/**
 * Every product route. Experience and which portfolios someone keeps
 * never remove a route — empty states explain how to start, they do not hide the page.
 */
export const APP_ROUTES = [
  "/brief",
  "/brief/archive",
  "/search",
  "/markets",
  "/research",
  "/markets/calendar",
  "/charts",
  "/screener",
  "/portfolio",
  "/portfolio/impact",
  "/portfolio/record",
  "/portfolio/insights",
  "/portfolio/earnings",
  "/portfolio/dividends",
  "/portfolio/recap",
  "/watchlist",
  "/learn",
  "/quiz",
  "/interview",
  "/calculator",
  "/alerts",
  "/settings",
] as const;

export type AppRoute = (typeof APP_ROUTES)[number];

export const DYNAMIC_ROUTES = ["/watchlist/[ticker]", "/learn/[slug]"] as const;

export const PRIMARY_NAV = [
  { href: "/brief", label: "Brief" },
  { href: "/markets", label: "Markets" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/watchlist", label: "Watchlist" },
  { href: "/learn", label: "Learn" },
] as const;

export type FeatureUser = {
  experience: Experience;
  usePractice: boolean;
  useReal: boolean;
};

export function routesForUser(user: FeatureUser): readonly AppRoute[] {
  // Suggestions may change with experience. The route list does not.
  const suggestionCount = suggestedLessonSlugs(user.experience).length + Number(user.usePractice) + Number(user.useReal);
  return suggestionCount >= 0 ? [...APP_ROUTES] : [...APP_ROUTES];
}

export function navigationForUser(user: FeatureUser) {
  return {
    primary: PRIMARY_NAV,
    routes: routesForUser(user),
    dynamic: DYNAMIC_ROUTES,
  };
}

/** Personalization only. Never used to hide navigation. */
export function suggestedLessonSlugs(experience: Experience): string[] {
  if (experience === "new") {
    return ["what-is-a-stock", "etfs", "index-funds", "compound-interest", "diversification"];
  }
  if (experience === "learning") {
    return ["interest-rates", "inflation", "reading-charts", "diversification", "roth-ira"];
  }
  return ["reading-charts", "interest-rates", "diversification", "inflation"];
}

export const STARTER_WATCHLIST = ["AAPL", "NKE", "SPOT", "CMG", "NFLX", "SBUX"] as const;

export function suggestedWatchlist(experience: Experience): string[] {
  if (experience === "professional") return [...STARTER_WATCHLIST, "NVDA", "JPM"];
  return [...STARTER_WATCHLIST];
}
