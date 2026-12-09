/**
 * Transaction lots: every holding is the sum of its buys and sells. Totals use the average-cost method:
 * a buy adds its shares and cost (fees included) to the pile; a sell removes shares at the current average
 * cost, and the difference between the sale proceeds (minus fees) and that cost is the realized gain.
 */

import { resolveSymbol } from "./symbols";

export type LotSide = "buy" | "sell";

export type Lot = {
  id: string;
  ticker: string;
  side: LotSide;
  shares: number;
  price: number;
  fees: number;
  note: string;
  /** Trade date, YYYY-MM-DD. */
  at: string;
  createdAt: string;
};

export type LotTotals = {
  shares: number;
  avgCost: number;
  costBasis: number;
  realized: number;
  firstDate: string | null;
  /** First transaction (in date order) that would sell more shares than were held at that point. */
  oversold: string | null;
};

const EPS = 1e-9;

/** Unknown dates ("") are treated as the earliest possible date: a starting position comes before dated trades. */
function dateKey(at: string): string {
  return at || "0000-00-00";
}

export function sortLots<T extends Pick<Lot, "at" | "createdAt" | "side">>(lots: T[]): T[] {
  // Same-day buys count before same-day sells so a buy-then-sell day works in any entry order.
  return [...lots].sort((a, b) => dateKey(a.at).localeCompare(dateKey(b.at)) || (a.side === b.side ? 0 : a.side === "buy" ? -1 : 1) || a.createdAt.localeCompare(b.createdAt));
}

export function lotTotals(lots: Pick<Lot, "id" | "side" | "shares" | "price" | "fees" | "at" | "createdAt">[]): LotTotals {
  let shares = 0;
  let cost = 0;
  let realized = 0;
  let firstDate: string | null = null;
  let oversold: string | null = null;
  for (const lot of sortLots(lots)) {
    if (lot.side === "buy") {
      if (shares <= EPS) firstDate = lot.at;
      shares += lot.shares;
      cost += lot.shares * lot.price + (lot.fees || 0);
      continue;
    }
    if (lot.shares > shares + 1e-6) {
      oversold ??= lot.id;
      continue;
    }
    const avg = shares > EPS ? cost / shares : 0;
    realized += lot.shares * lot.price - (lot.fees || 0) - lot.shares * avg;
    cost -= lot.shares * avg;
    shares -= lot.shares;
    if (shares <= 1e-6) {
      shares = 0;
      cost = 0;
    }
  }
  return { shares: round(shares, 6), avgCost: shares > EPS ? cost / shares : 0, costBasis: shares > EPS ? cost : 0, realized, firstDate, oversold };
}

/** Cash a transaction moves in a practice book: buys spend price × shares plus fees, sells bring back the proceeds minus fees. */
export function cashEffect(lot: Pick<Lot, "side" | "shares" | "price" | "fees">): number {
  const gross = lot.shares * lot.price;
  return lot.side === "buy" ? -(gross + (lot.fees || 0)) : gross - (lot.fees || 0);
}

/** Stored in lots.at when the user does not know the purchase date. Sorts before any real date. */
export const UNKNOWN_DATE = "";

export type LotDraft = { ticker: string; side: LotSide; shares: number; price: number; fees: number; note: string; at: string };

/** Validates a transaction typed into the form. Returns a plain message on a problem. */
export function readLotDraft(input: Record<string, unknown>, today: string): { ok: true; draft: LotDraft } | { ok: false; error: string } {
  const ticker = resolveSymbol(String(input.ticker ?? ""));
  const side: LotSide = String(input.side ?? "buy") === "sell" ? "sell" : "buy";
  const shares = Number(input.shares);
  const price = Number(input.price);
  const fees = input.fees === undefined || input.fees === null || input.fees === "" ? 0 : Number(input.fees);
  // "I don't know the date": stored as an empty date and shown as "Date unknown".
  const unknownDate = ["on", "1", "true", "yes"].includes(String(input.unknownDate ?? "").toLowerCase()) || String(input.at ?? "").trim().toLowerCase() === "unknown";
  const at = unknownDate ? UNKNOWN_DATE : String(input.at ?? "").trim() || today;
  // A starting position can be entered as the total amount paid instead of the price per share.
  const total = input.total === undefined || input.total === null || input.total === "" ? null : Number(input.total);
  const note = String(input.note ?? "").trim().slice(0, 140);
  if (!/^[A-Z][A-Z.\-]{0,9}$/.test(ticker)) return { ok: false, error: "Enter a ticker, like AMZN." };
  if (!(shares > 0) || shares > 1e9) return { ok: false, error: "Shares has to be more than zero." };
  let perShare = price;
  if (total !== null && String(input.costMode ?? "total") === "total") {
    if (!(total >= 0) || total > 1e12) return { ok: false, error: "Enter the total amount paid." };
    perShare = Math.round((total / shares) * 1e6) / 1e6;
  }
  if (!(perShare >= 0) || perShare > 1e7) return { ok: false, error: "Enter the price per share." };
  if (!(fees >= 0)) return { ok: false, error: "Fees can't be negative." };
  if (at !== UNKNOWN_DATE && (!/^\d{4}-\d{2}-\d{2}$/.test(at) || Number.isNaN(Date.parse(`${at}T00:00:00Z`)))) return { ok: false, error: "Pick a date." };
  if (at > today) return { ok: false, error: "The date can't be in the future." };
  if (at !== UNKNOWN_DATE && at < "1970-01-01") return { ok: false, error: "Pick a later date." };
  return { ok: true, draft: { ticker, side, shares, price: perShare, fees, note, at } };
}

export type CsvLot = { ticker: string; side: LotSide; shares: number; price: number; fees: number; at: string; note: string };

/**
 * Two CSV shapes:
 * - holdings: ticker, shares, cost_basis (per share), purchase_date — one starting buy per ticker;
 * - transactions: date, ticker, side (buy/sell), shares, price, fees (optional), note (optional) — one row per lot.
 */
export function parseLotsCsv(text: string, today: string): { mode: "holdings" | "lots"; rows: CsvLot[]; errors: string[] } {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return { mode: "holdings", rows: [], errors: ["The file is empty."] };
  const header = lines[0].split(",").map((cell) => cell.trim().toLowerCase().replace(/\s+/g, "_"));
  const at = (...names: string[]) => header.findIndex((cell) => names.includes(cell));
  const tickerAt = at("ticker", "symbol");
  const sharesAt = at("shares", "quantity", "qty");
  const sideAt = at("side", "type", "action");
  const priceAt = at("price", "price_per_share");
  const costAt = at("cost_basis", "costbasis", "cost", "avg_cost");
  const dateAt = at("date", "purchase_date", "opened_at", "trade_date");
  const feesAt = at("fees", "fee", "commission");
  const noteAt = at("note", "notes", "memo");
  const mode = sideAt >= 0 || (priceAt >= 0 && costAt < 0) ? "lots" : "holdings";
  // No header row: someone pasted just "AMZN,5,180" or "2026-03-12,AMZN,buy,5,180". Work out the columns from the first row.
  const headerless = tickerAt < 0 || sharesAt < 0 || (mode === "lots" ? priceAt < 0 : costAt < 0);
  let cols: { ticker: number; shares: number; price: number; date: number; side: number; fees: number };
  let lotsMode = mode === "lots";
  if (headerless) {
    const first = splitCells(lines[0]);
    const isDate = (cell: string) => normalizeDate(cell) !== null;
    const isSide = (cell: string) => /^(buy|bought|b|sell|sold|s)$/i.test(cell);
    if (first.length >= 4 && isDate(first[0])) {
      // date, ticker, [side], shares, price
      const sideAt1 = isSide(first[2] ?? "");
      cols = { date: 0, ticker: 1, side: sideAt1 ? 2 : -1, shares: sideAt1 ? 3 : 2, price: sideAt1 ? 4 : 3, fees: -1 };
      lotsMode = sideAt1;
    } else if (first.length >= 2 && !isDate(first[0])) {
      // ticker, shares, cost per share, [date]
      cols = { ticker: 0, shares: 1, price: 2, date: 3, side: -1, fees: -1 };
    } else {
      return { mode, rows: [], errors: ["Expected columns: ticker, shares, cost_basis, purchase_date — or date, ticker, side, shares, price."] };
    }
  } else {
    cols = { ticker: tickerAt, shares: sharesAt, price: mode === "lots" ? priceAt : costAt, date: dateAt, side: sideAt, fees: feesAt };
  }
  const dataLines = headerless ? lines : lines.slice(1);
  const firstRowNumber = headerless ? 1 : 2;
  const rows: CsvLot[] = [];
  const errors: string[] = [];
  dataLines.forEach((line, index) => {
    const cells = splitCells(line);
    const rowNo = index + firstRowNumber;
    const sideText = cols.side >= 0 ? (cells[cols.side] ?? "").toLowerCase() : "buy";
    const side: LotSide | null = /^(buy|bought|b)$/.test(sideText) ? "buy" : /^(sell|sold|s)$/.test(sideText) ? "sell" : null;
    const rawDate = cols.date >= 0 ? cells[cols.date] ?? "" : "";
    // A blank date (or no date column) means the purchase date is unknown, not today.
    const date = normalizeDate(rawDate) ?? (rawDate ? null : UNKNOWN_DATE);
    const typed = (cells[cols.ticker] ?? "").trim();
    const ticker = resolveSymbol(typed);
    const sharesText = (cells[cols.shares] ?? "").replace(/[$,]/g, "");
    const priceText = cols.price >= 0 ? (cells[cols.price] ?? "").replace(/[$,]/g, "") : "";
    const read = readLotDraft(
      {
        ticker,
        side: side ?? "buy",
        shares: Number(sharesText),
        price: Number(priceText),
        fees: cols.fees >= 0 ? (cells[cols.fees] ?? "").replace(/[$,]/g, "") : "",
        note: noteAt >= 0 && !headerless ? cells[noteAt] : "",
        at: date ?? "bad",
        unknownDate: date === UNKNOWN_DATE ? "on" : "",
      },
      today,
    );
    if (!side || date === null || !read.ok) {
      const reason = !typed
        ? "no ticker"
        : !/^[A-Z][A-Z.\-]{0,9}$/.test(ticker)
          ? `\u201c${typed}\u201d is not a ticker or a company name Ticq knows`
          : !side
            ? "the side has to be buy or sell"
            : date === null
              ? `the date \u201c${rawDate}\u201d could not be read`
              : !read.ok
                ? read.error.replace(/\.$/, "").replace(/^./, (c) => c.toLowerCase())
                : "could not be read";
      errors.push(`Row ${rowNo} could not be read: ${reason}.`);
      return;
    }
    rows.push(read.draft);
  });
  return { mode: lotsMode ? "lots" : "holdings", rows, errors };
}

function splitCells(line: string): string[] {
  return line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, ""));
}

function normalizeDate(text: string): string | null {
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (us) {
    const year = us[3].length === 2 ? `20${us[3]}` : us[3];
    return `${year}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  }
  return null;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
