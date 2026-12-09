import { COMPANIES } from "../catalog";

/**
 * People type company names ("Amazon", "google") as well as tickers. Map a name to its ticker so a name is never
 * stored as if it were a ticker. Only names we know are mapped; anything else is left as typed.
 */
const EXTRA_NAMES: Record<string, string> = {
  GOOGLE: "GOOGL",
  ALPHABET: "GOOGL",
  FACEBOOK: "META",
  "BERKSHIRE HATHAWAY": "BRK.B",
};

const NAMES: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const company of COMPANIES) {
    map[company.name.toUpperCase()] = company.ticker;
    // "Delta Air Lines" -> "DELTA"; only when the first word is distinctive enough.
    const first = company.name.split(/\s+/)[0].toUpperCase();
    if (first.length >= 4 && !(first in map)) map[first] = company.ticker;
  }
  return { ...map, ...EXTRA_NAMES };
})();

/** Returns the ticker for a typed ticker or company name (upper-cased, trimmed). */
export function resolveSymbol(input: string): string {
  const text = input.trim().toUpperCase().replace(/\s+/g, " ");
  if (COMPANIES.some((company) => company.ticker === text)) return text;
  return NAMES[text] ?? NAMES[text.replace(/[.,]/g, "")] ?? text;
}
