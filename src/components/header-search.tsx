"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

type Results = {
  q: string;
  stocks: { ticker: string; name: string }[];
  stories: { id: string; headline: string; source: string }[];
  lessons: { slug: string; title: string; dek: string }[];
  terms: { term: string; definition: string; href: string }[];
  yours: string[];
};

const RECENT_KEY = "ticq-recent-searches";
const POPULAR = ["AAPL", "NVDA", "UBER", "TSLA", "COST", "SPY"];

function readRecent(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(value) ? value.filter((item) => typeof item === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}

/** Header search: stocks and companies, recent stories, Learn lessons and glossary terms. */
export function HeaderSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [data, setData] = useState<Results | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const query = q.trim();

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 30);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current && !panelRef.current.contains(target) && !(target instanceof Element && target.closest(".search-toggle"))) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !query) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
        .then((json: Results) => {
          setData(json);
          setFailed(false);
          setLoading(false);
        })
        .catch((error) => {
          if ((error as Error).name === "AbortError") return;
          setFailed(true);
          setLoading(false);
        });
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  const remember = (value: string) => {
    const next = [value, ...readRecent().filter((item) => item.toLowerCase() !== value.toLowerCase())].slice(0, 6);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };

  const close = () => setOpen(false);
  const go = (href: string) => {
    if (query) remember(query);
    setOpen(false);
    router.push(href);
  };

  // Opening with an empty box loads the reader's own stocks for the suggestions.
  useEffect(() => {
    if (!open || data) return;
    fetch("/api/search?q=")
      .then((response) => (response.ok ? response.json() : null))
      .then((json: Results | null) => {
        if (json) setData((prev) => prev ?? json);
      })
      .catch(() => undefined);
  }, [open, data]);

  const toggle = () => {
    setOpen((value) => {
      if (!value) setRecent(readRecent());
      return !value;
    });
  };

  const current = data && data.q.toLowerCase() === query.toLowerCase() ? data : null;
  const total = current ? current.stocks.length + current.stories.length + current.lessons.length + current.terms.length : 0;
  const tickerGuess = query.toUpperCase();
  const looksLikeTicker = /^[A-Z][A-Z0-9.\-]{0,9}$/.test(tickerGuess) && !query.includes(" ");

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!query) return;
    const exact = current?.stocks.find((stock) => stock.ticker === tickerGuess);
    if (exact) return go(`/research/${encodeURIComponent(exact.ticker)}`);
    if (looksLikeTicker && query === query.toUpperCase()) return go(`/research/${encodeURIComponent(tickerGuess)}`);
    if (current?.stocks.length) return go(`/research/${encodeURIComponent(current.stocks[0].ticker)}`);
    go(`/search?q=${encodeURIComponent(query)}`);
  };

  const suggestions = (label: string, items: string[]) =>
    items.length ? (
      <div className="search-suggest">
        <p className="search-group">{label}</p>
        <div className="row">
          {items.map((ticker) => (
            <Link key={ticker} className="pill" href={`/research/${encodeURIComponent(ticker)}`} onClick={close}>
              {ticker}
            </Link>
          ))}
        </div>
      </div>
    ) : null;

  return (
    <div className="header-search">
      <button type="button" className="icon-link search-toggle" aria-label="Search" aria-expanded={open} aria-controls={id} onClick={toggle}>
        <Search size={18} />
      </button>
      {open ? (
        <div className="search-panel" id={id} ref={panelRef} role="dialog" aria-label="Search Ticq">
          <form className="search-bar" role="search" onSubmit={onSubmit}>
            <Search size={18} aria-hidden="true" className="search-bar-icon" />
            <input
              ref={inputRef}
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder="Stocks, companies, news, lessons"
              aria-label="Search stocks, companies, news and lessons"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              enterKeyHint="search"
              type="search"
            />
            {q ? (
              <button type="button" className="icon-link" aria-label="Clear search" onClick={() => { setQ(""); inputRef.current?.focus(); }}>
                <X size={16} />
              </button>
            ) : null}
            <button type="button" className="search-cancel" onClick={close}>Cancel</button>
          </form>
          <div className="search-results" aria-live="polite">
            {!query ? (
              <>
                {suggestions("Recent searches", recent)}
                {suggestions("Your stocks", data?.yours ?? [])}
                {suggestions("Popular", POPULAR)}
                <p className="muted small search-hint">Type a ticker or company, like NVDA or Costco, or a topic like dividends.</p>
              </>
            ) : (
              <>
                {loading && !current ? <p className="muted small search-hint">Searching…</p> : null}
                {failed ? <p className="muted small search-hint">Search isn&apos;t available right now. Try again in a moment.</p> : null}
                {current && !total && !loading ? (
                  <p className="muted small search-hint">No matches for “{query}”. Try a ticker, a company name, or a topic.</p>
                ) : null}
                {current?.stocks.length ? (
                  <section>
                    <p className="search-group">Stocks</p>
                    {current.stocks.map((stock) => (
                      <Link key={stock.ticker} className="search-result" href={`/research/${encodeURIComponent(stock.ticker)}`} onClick={() => { remember(query); close(); }}>
                        <span className="ticker">{stock.ticker}</span>
                        <span className="search-result-text">{stock.name}</span>
                      </Link>
                    ))}
                  </section>
                ) : null}
                {current?.stories.length ? (
                  <section>
                    <p className="search-group">Stories</p>
                    {current.stories.map((story) => (
                      <Link key={story.id} className="search-result" href={`/story/${encodeURIComponent(story.id)}`} onClick={() => { remember(query); close(); }}>
                        <span className="search-result-text">{story.headline}</span>
                        {story.source ? <span className="faint small">{story.source}</span> : null}
                      </Link>
                    ))}
                  </section>
                ) : null}
                {current?.lessons.length || current?.terms.length ? (
                  <section>
                    <p className="search-group">Learn</p>
                    {current.lessons.map((lesson) => (
                      <Link key={lesson.slug} className="search-result" href={`/learn/${lesson.slug}`} onClick={() => { remember(query); close(); }}>
                        <span className="search-result-text">{lesson.title}</span>
                        <span className="faint small">Lesson</span>
                      </Link>
                    ))}
                    {current.terms.map((term) => (
                      <Link key={term.term} className="search-result" href={term.href} onClick={() => { remember(query); close(); }}>
                        <span className="search-result-text"><strong>{term.term}</strong>: {term.definition}</span>
                      </Link>
                    ))}
                  </section>
                ) : null}
                {query ? (
                  <Link className="search-result search-all" href={`/search?q=${encodeURIComponent(query)}`} onClick={() => { remember(query); close(); }}>
                    <span className="search-result-text">See all story results for “{query}” ›</span>
                  </Link>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
