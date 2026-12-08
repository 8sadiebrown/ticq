/** A dated FRED reading. FRED marks a missing reading with "."; those never become numbers. */
export type Observation = { date: string; value: number };

export function parseObservations(json: unknown): Observation[] {
  if (!json || typeof json !== "object") return [];
  const rows = (json as { observations?: unknown }).observations;
  if (!Array.isArray(rows)) return [];
  const out: Observation[] = [];
  for (const row of rows as { date?: unknown; value?: unknown }[]) {
    if (typeof row.date !== "string" || typeof row.value !== "string") continue;
    const value = Number(row.value);
    if (row.value.trim() === "." || !Number.isFinite(value)) continue;
    out.push({ date: row.date, value });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export type YearOverYear = { asOf: string; pct: number; previousAsOf: string | null; previousPct: number | null };

function monthKey(date: string): string {
  return date.slice(0, 7);
}

function yearAgo(date: string): string {
  return `${Number(date.slice(0, 4)) - 1}${date.slice(4, 7)}`;
}

/**
 * Year-over-year change of an index series (CPI). It uses the latest month that also has a reading twelve months
 * earlier, so a gap in the official data (FRED has one for Oct 2025) never produces a made-up number.
 */
export function yearOverYear(observations: Observation[]): YearOverYear | null {
  const byMonth = new Map(observations.map((item) => [monthKey(item.date), item]));
  const months = [...byMonth.keys()].sort().reverse();
  const results: { asOf: string; pct: number }[] = [];
  for (const month of months) {
    const current = byMonth.get(month);
    const before = byMonth.get(yearAgo(month));
    if (!current || !before || !(before.value > 0)) continue;
    results.push({ asOf: current.date, pct: (current.value / before.value - 1) * 100 });
    if (results.length === 2) break;
  }
  if (!results.length) return null;
  return { asOf: results[0].asOf, pct: results[0].pct, previousAsOf: results[1]?.asOf ?? null, previousPct: results[1]?.pct ?? null };
}

export type MacroId = "fed_funds" | "us10y" | "us2y" | "cpi" | "unemployment" | "mortgage";

export type MacroItem = {
  id: MacroId;
  label: string;
  /** Current reading, in percent. */
  value: number;
  asOf: string;
  /** Change versus the reading before it, in percentage points; null when there is none. */
  change: number | null;
  /** How often the source updates, for the "as of" line. */
  cadence: string;
  source: string;
  explain: string;
};

export type MacroSnapshot = { fetchedAt: string; items: MacroItem[] };

export const MACRO_SERIES: { id: MacroId; series: string; label: string; cadence: string; source: string; explain: string; limit: number }[] = [
  { id: "fed_funds", series: "DFF", label: "Fed funds rate", cadence: "daily", source: "Federal Reserve", limit: 5, explain: "The rate banks charge each other overnight. The Fed moves it to speed up or cool down the economy, and loans and savings rates follow." },
  { id: "us10y", series: "DGS10", label: "10-year Treasury yield", cadence: "daily", source: "U.S. Treasury", limit: 10, explain: "What the U.S. government pays to borrow for ten years. Mortgage rates track it, and stocks can wobble when it jumps." },
  { id: "us2y", series: "DGS2", label: "2-year Treasury yield", cadence: "daily", source: "U.S. Treasury", limit: 10, explain: "The two-year borrowing rate. It leans toward what traders expect the Fed to do next." },
  { id: "cpi", series: "CPIAUCSL", label: "Inflation (CPI, year over year)", cadence: "monthly", source: "Bureau of Labor Statistics", limit: 30, explain: "How much more everyday goods and services cost than a year ago. Ticq works this out from the official price index." },
  { id: "unemployment", series: "UNRATE", label: "Unemployment rate", cadence: "monthly", source: "Bureau of Labor Statistics", limit: 6, explain: "The share of people looking for work who can't find it. A rising rate often means a cooling economy." },
  { id: "mortgage", series: "MORTGAGE30US", label: "30-year mortgage rate", cadence: "weekly", source: "Freddie Mac", limit: 6, explain: "The average rate on a 30-year fixed home loan. It moves with the 10-year yield." },
];

/** Build the display items from raw observations keyed by series id. A series with no usable reading is left out, not guessed. */
export function buildMacro(raw: Record<string, Observation[]>, fetchedAt: string): MacroSnapshot {
  const items: MacroItem[] = [];
  for (const spec of MACRO_SERIES) {
    const observations = raw[spec.series] ?? [];
    const meta = { id: spec.id, label: spec.label, cadence: spec.cadence, source: spec.source, explain: spec.explain };
    if (spec.id === "cpi") {
      const yoy = yearOverYear(observations);
      if (yoy) items.push({ ...meta, value: yoy.pct, asOf: yoy.asOf, change: yoy.previousPct === null ? null : yoy.pct - yoy.previousPct });
      continue;
    }
    const last = observations.at(-1);
    if (!last) continue;
    const before = observations.at(-2);
    items.push({ ...meta, value: last.value, asOf: last.date, change: before ? last.value - before.value : null });
  }
  return { fetchedAt, items };
}

/** "Dec 5, 2026" for daily and weekly readings, "Sep 2026" for monthly ones. */
export function asOfLabel(date: string, cadence: string): string {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month) return date;
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return cadence === "monthly" ? `${names[month - 1]} ${year}` : `${names[month - 1]} ${day}, ${year}`;
}

export function macroIsStale(snapshot: MacroSnapshot | null, nowMs: number, maxAgeMs: number): boolean {
  if (!snapshot) return true;
  const fetched = Date.parse(snapshot.fetchedAt);
  return !Number.isFinite(fetched) || nowMs - fetched > maxAgeMs;
}
