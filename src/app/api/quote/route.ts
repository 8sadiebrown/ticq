import { currentUser } from "@/lib/auth";
import { finnhubEnabled, getQuotes } from "@/lib/finnhub/client";

/** Current price for one ticker, for prefilling the add-transaction form. Signed-in readers only; cached upstream. */
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const ticker = (new URL(request.url).searchParams.get("t") ?? "").toUpperCase().replace(/[^A-Z.\-]/g, "").slice(0, 10);
  if (!ticker || !finnhubEnabled()) return Response.json({ ticker, price: null });
  const quotes = await getQuotes([ticker]).catch(() => ({}) as Record<string, null>);
  const quote = quotes[ticker];
  return Response.json({ ticker, price: quote?.price ?? null }, { headers: { "Cache-Control": "private, max-age=30" } });
}
