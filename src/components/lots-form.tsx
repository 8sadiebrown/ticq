"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { addLot } from "@/lib/actions";
import { resolveSymbol } from "@/lib/engine/symbols";

type Option = { ticker: string; name: string; price: number | null };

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
  const [open, setOpen] = useState(false);
  const [unknownDate, setUnknownDate] = useState(false);
  const [costMode, setCostMode] = useState<"price" | "total">("price");
  const dateId = useId();
  const priceId = useId();
  const tickerId = useId();
  const listId = useId();
  const typed = ticker.trim().toUpperCase();
  // Suggestions match what was typed and, when that is a company name ("GOOGLE"), its ticker (GOOGL) too.
  const alias = resolveSymbol(typed);
  const suggestions = useMemo(() => {
    const query = typed;
    const starts = options.filter((option) => option.ticker.startsWith(query));
    const named = options.filter((option) => !starts.includes(option) && (option.name.toUpperCase().includes(query) || (alias !== undefined && option.ticker === alias)));
    return [...starts, ...named].slice(0, 8);
  }, [options, typed, alias]);
  const showSuggestions = open && suggestions.length > 0 && !(suggestions.length === 1 && suggestions[0].ticker === typed);
  const pick = (value: string) => {
    setTicker(value);
    setOpen(false);
    const quote = priceOf(value);
    if (quote && !priceTouched) setPrice(quote.toFixed(2));
  };
  // "Amazon" or "google" is the company, not a ticker: look it up by its ticker (AMZN, GOOGL).
  const symbol = resolveSymbol(ticker);
  // Prefill with the live quote when there is one .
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
        <div className="field span-2 ticker-picker">
          <label htmlFor={tickerId}>Ticker{defaultTicker ? <span className="faint small"> · change it to add another company</span> : null}</label>
          <input
            id={tickerId}
            name="ticker"
            value={ticker}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            placeholder="Type a ticker or company, e.g. AMZN"
            required
            role="combobox"
            aria-expanded={showSuggestions}
            aria-controls={listId}
            aria-autocomplete="list"
            onFocus={() => setOpen(true)}
            onBlur={() =>
              setTimeout(() => {
                setOpen(false);
                // Leaving the field with a company name in it turns it into the ticker.
                setTicker((current) => resolveSymbol(current) || current);
              }, 150)
            }
            onChange={(event) => {
              const next = event.target.value.toUpperCase();
              setTicker(next);
              setOpen(true);
              const quote = priceOf(next);
              if (quote && !priceTouched) setPrice(quote.toFixed(2));
            }}
          />
          {showSuggestions ? (
            <ul id={listId} className="ticker-suggestions" role="listbox">
              {suggestions.map((option) => (
                <li key={option.ticker} role="option" aria-selected={option.ticker === symbol}>
                  <button
                    type="button"
                    // Keep focus in the input so the list does not close before the tap registers (iOS Safari).
                    onPointerDown={(event) => event.preventDefault()}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => pick(option.ticker)}
                  >
                    <span className="ticker">{option.ticker}</span>
                    <span className="muted">{option.name}</span>
                    {typeof option.price === "number" && option.price > 0 ? <span className="num faint">${option.price.toFixed(2)}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="field date-field">
          <label htmlFor={dateId}>Date</label>
          <input id={dateId} name="at" type="date" defaultValue={today} max={today} disabled={unknownDate} />
          <label className="check-inline"><input type="checkbox" name="unknownDate" checked={unknownDate} onChange={(event) => setUnknownDate(event.target.checked)} /> I don&apos;t know the date</label>
        </div>
        <label className="field shares-field">Shares<input name="shares" type="number" inputMode="decimal" min="0" step="any" placeholder="5" required /></label>
        <div className="field">
          <label htmlFor={priceId}>{costMode === "total" ? "Total amount paid" : "Price per share"}</label>
          {costMode === "total" ? (
            <input key="total" id={priceId} name="total" type="number" inputMode="decimal" min="0" step="any" placeholder="e.g. 760" required />
          ) : (
            <input key="price" id={priceId} name="price" type="number" inputMode="decimal" min="0" step="any" value={price} placeholder="0.00" required onChange={(event) => { setPrice(event.target.value); setPriceTouched(true); }} />
          )}
          <input type="hidden" name="costMode" value={costMode} />
          <button type="button" className="link-btn small" onClick={() => setCostMode(costMode === "total" ? "price" : "total")}>
            {costMode === "total" ? "Enter price per share instead" : "Enter total amount paid instead"}
          </button>
        </div>
        <label className="field">Fees<input name="fees" type="number" inputMode="decimal" min="0" step="any" placeholder="Optional" /></label>
        <label className="field span-2">Note<input name="note" maxLength={140} placeholder="Optional, e.g. bought on the dip" /></label>
      </div>
      <p className="faint small" style={{ margin: 0 }}>
        {known && typeof known.price === "number" && known.price > 0 ? `${known.name} · current price $${known.price.toFixed(2)}. ` : known ? `${known.name}. ` : ""}
        {book === "practice" && typeof cash === "number" ? `Practice cash: $${cash.toLocaleString("en-US", { maximumFractionDigits: 2 })}.` : ""}
      </p>
      <button className="btn" type="submit">Add transaction</button>
    </form>
  );
}
