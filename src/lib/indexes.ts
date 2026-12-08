import "server-only";

import { finnhubEnabled, getQuotes } from "./finnhub/client";

/** Index funds that stand in for the indexes: Finnhub's free plan has live fund quotes but not index levels. */
export const INDEX_FUNDS = [
  { id: "SPX", name: "S&P 500", fund: "SPY" },
  { id: "NDX", name: "Nasdaq-100", fund: "QQQ" },
  { id: "DJI", name: "Dow", fund: "DIA" },
  { id: "RUT", name: "Russell 2000", fund: "IWM" },
] as const;

export type IndexTile = { id: string; name: string; fund: string; price: number | null; changePct: number | null };

export async function getIndexes(): Promise<IndexTile[]> {
  const quotes = finnhubEnabled() ? await getQuotes(INDEX_FUNDS.map((item) => item.fund)).catch(() => ({})) as Record<string, { price: number; prevClose: number } | null> : {};
  return INDEX_FUNDS.map((item) => {
    const quote = quotes[item.fund];
    return { id: item.id, name: item.name, fund: item.fund, price: quote?.price ?? null, changePct: quote ? quote.price / quote.prevClose - 1 : null };
  });
}
