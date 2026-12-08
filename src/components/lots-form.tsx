"use client";

import { useEffect, useState } from "react";
import { addLot } from "@/lib/actions";

type Option = { ticker: string; name: string; price: number };

/**
 * Add-transaction form: ticker with autocomplete, buy/sell, date (today by default), shares, price prefilled
 * with the current quote (editable), optional fees and note. Works on a phone: native date picker and
 * decimal keypads.
 */
export function AddLotForm({
  options,
  books,
  defaultBook,
  defaultTicker = "",
  today,
}: {
  options: Option[];
  books: { kind: "real" | "practice"; label: string; cash?: number }[];
  defaultBook: "real" | "practice";
  defaultTicker?: string;
  today: string;
}) {
  const priceOf = (ticker: string) => options.find((option) => option.ticker === ticker.trim().toUpperCase())?.price;
  const [ticker, setTicker] = useState(defaultTicker);
  const [price, setPrice] = useState(() => {
    const quote = priceOf(defaultTicker);
    return quote ? quote.toFixed(2) : "";
  });
  const [priceTouched, setPriceTouched] = useState(false);
  const [book, setBook] = useState(books.some((item) => item.kind === defaultBook) ? defaultBook : books[0]?.kind ?? "real");
  const [live, setLive] = useState<Record<string, number>>({});
  const symbol = ticker.trim().toUpperCase();
  // Prefill with the live quote when there is one (the list's price can be a sample for names not followed yet).
  useEffect(() => {
    if (!/^[A-Z][A-Z.\-]{0,9}$/.test(symbol) || live[symbol] !== undefined) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/quote?t=${encodeURIComponent(symbol)}`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((body: { price?: number | null } | null) => {
          const value = body?.price;
          if (typeof value !== "number" || !(value > 0)) return;
          setLive((current) => ({ ...current, [symbol]: value }));
          if (!priceTouched) setPrice(value.toFixed(2));
        })
        .catch(() => undefined);
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [symbol, live, priceTouched]);
  const listed = options.find((option) => option.ticker === symbol);
  const known = listed ? { ...listed, price: live[symbol] ?? listed.price } : live[symbol] ? { ticker: symbol, name: symbol, price: live[symbol] } : undefined;
  const cash = books.find((item) => item.kind === book)?.cash;

  return (
    <form action={addLot} className="grid" style={{ marginTop: 8 }}>
      {books.length > 1 ? (
        <div className="seg" role="radiogroup" aria-label="Portfolio">
          {books.map((item) => (
            <label key={item.kind}>
              <input type="radio" name="book" value={item.kind} checked={book === item.kind} onChange={() => setBook(item.kind)} />
              {item.label}
            </label>
          ))}
        </div>
      ) : (
        <input type="hidden" name="book" value={book} />
      )}
      <div className="seg" role="radiogroup" aria-label="Buy or sell">
        <label><input type="radio" name="side" value="buy" defaultChecked /> Buy</label>
        <label><input type="radio" name="side" value="sell" /> Sell</label>
      </div>
      <div className="form-grid">
        <label className="field span-2">Ticker
          <input
            name="ticker"
            list="lot-tickers"
            value={ticker}
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="AMZN"
            required
            onChange={(event) => {
              const next = event.target.value.toUpperCase();
              setTicker(next);
              const quote = priceOf(next);
              if (quote && !priceTouched) setPrice(quote.toFixed(2));
            }}
          />
        </label>
        <datalist id="lot-tickers">
          {options.map((option) => <option key={option.ticker} value={option.ticker}>{option.name}</option>)}
        </datalist>
        <label className="field">Date<input name="at" type="date" defaultValue={today} max={today} required /></label>
        <label className="field">Shares<input name="shares" type="number" inputMode="decimal" min="0" step="any" placeholder="5" required /></label>
        <label className="field">Price per share
          <input name="price" type="number" inputMode="decimal" min="0" step="any" value={price} placeholder="0.00" required onChange={(event) => { setPrice(event.target.value); setPriceTouched(true); }} />
        </label>
        <label className="field">Fees<input name="fees" type="number" inputMode="decimal" min="0" step="any" placeholder="Optional" /></label>
        <label className="field span-2">Note<input name="note" maxLength={140} placeholder="Optional, e.g. bought on the dip" /></label>
      </div>
      <p className="faint small" style={{ margin: 0 }}>
        {known ? `${known.name} · current price $${known.price.toFixed(2)}. ` : ""}
        {book === "practice" && typeof cash === "number" ? `Practice cash: $${cash.toLocaleString("en-US", { maximumFractionDigits: 2 })}.` : ""}
      </p>
      <button className="btn" type="submit">Add transaction</button>
    </form>
  );
}
