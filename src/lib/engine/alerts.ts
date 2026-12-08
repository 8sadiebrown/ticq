import { isQuietHours } from "./time";
import type { ScopedPosition } from "./types";

export type AlertKind =
  | "price_above"
  | "price_below"
  | "pct_move"
  | "unusual_volume"
  | "earnings"
  | "rating_change"
  | "insider"
  | "filing"
  | "sentiment_shift"
  | "news_impact";

export type AlertRule = {
  id: string;
  ticker: string;
  kind: AlertKind;
  threshold?: number;
  forms?: string[];
};

export type QuoteSnap = { price: number; changePct: number; volume?: number; avgVolume?: number };

export type MarketEvent = {
  id: string;
  ticker: string;
  kind: "earnings" | "rating_change" | "insider" | "filing" | "sentiment_shift" | "unusual_volume";
  form?: string;
};

export type ImpactHit = {
  ticker: string;
  confidence: number;
  magnitude: number;
  direction: "positive" | "negative" | "mixed";
  summary: string;
  /** The story behind the alert, so the alert can open it. */
  storyId?: string;
};

export type Channels = { inApp: boolean; push: boolean; email: boolean };

export type FiredAlert = {
  key: string;
  ruleId: string;
  ticker: string;
  title: string;
  body: string;
  channels: ("in_app" | "push" | "email")[];
  deferred: boolean;
  storyId?: string;
};

const EVENT_KIND: Record<string, AlertKind> = {
  earnings: "earnings",
  rating_change: "rating_change",
  insider: "insider",
  filing: "filing",
  sentiment_shift: "sentiment_shift",
  unusual_volume: "unusual_volume",
};

export function evaluateAlerts(input: {
  rules: AlertRule[];
  positions: ScopedPosition[];
  watchlist: string[];
  quotes: Record<string, QuoteSnap>;
  events: MarketEvent[];
  impacts: ImpactHit[];
  alreadyFired: string[];
  now: Date;
  timeZone: string;
  quietStart: number;
  quietEnd: number;
  channels: Channels;
}): FiredAlert[] {
  const held = new Set(input.positions.map((position) => position.ticker));
  const watched = new Set(input.watchlist);
  const scope = new Set([...held, ...watched]);
  const fired = new Set(input.alreadyFired);
  const quiet = isQuietHours(input.now, input.timeZone, input.quietStart, input.quietEnd);
  const out: FiredAlert[] = [];

  const push = (rule: AlertRule, ticker: string, key: string, title: string, body: string, storyId?: string) => {
    if (fired.has(key)) return;
    if (!scope.has(ticker)) return;
    fired.add(key);
    const channels: FiredAlert["channels"] = [];
    if (input.channels.inApp) channels.push("in_app");
    if (!quiet && input.channels.push) channels.push("push");
    if (!quiet && input.channels.email) channels.push("email");
    if (channels.length === 0) return;
    out.push({
      key,
      ruleId: rule.id,
      ticker,
      title,
      body,
      channels,
      deferred: quiet,
      ...(storyId ? { storyId } : {}),
    });
  };

  for (const rule of input.rules) {
    const tickers = rule.ticker === "*" ? [...scope] : [rule.ticker];
    for (const ticker of tickers) {
      const quote = input.quotes[ticker];
      if (rule.kind === "price_above" && quote && rule.threshold !== undefined && quote.price >= rule.threshold) {
        push(rule, ticker, `${rule.id}:${ticker}:above`, `Ticq · ${ticker} is at ${quote.price.toFixed(2)}`, `${ticker} crossed your price alert at ${rule.threshold}.`);
      }
      if (rule.kind === "price_below" && quote && rule.threshold !== undefined && quote.price <= rule.threshold) {
        push(rule, ticker, `${rule.id}:${ticker}:below`, `Ticq · ${ticker} is at ${quote.price.toFixed(2)}`, `${ticker} fell through your price alert at ${rule.threshold}.`);
      }
      if (
        rule.kind === "pct_move" &&
        quote &&
        rule.threshold !== undefined &&
        Math.abs(quote.changePct) >= rule.threshold
      ) {
        push(
          rule,
          ticker,
          `${rule.id}:${ticker}:pct:${quote.changePct.toFixed(4)}`,
          `Ticq · ${ticker} moved ${(quote.changePct * 100).toFixed(1)}%`,
          `${ticker} moved more than your ${(rule.threshold * 100).toFixed(1)}% threshold.`,
        );
      }
      if (rule.kind === "unusual_volume" && quote?.volume && quote.avgVolume && rule.threshold !== undefined) {
        if (quote.volume >= quote.avgVolume * rule.threshold) {
          push(rule, ticker, `${rule.id}:${ticker}:vol`, `Ticq · unusual volume in ${ticker}`, `${ticker} volume is elevated versus its recent average.`);
        }
      }
      if (rule.kind === "news_impact") {
        for (const hit of input.impacts) {
          if (hit.ticker !== ticker) continue;
          if (hit.confidence < 0.7 || hit.magnitude < 60) continue;
          push(rule, ticker, `${rule.id}:${hit.ticker}:impact`, `Ticq · news may matter for ${hit.ticker}`, hit.summary, hit.storyId);
        }
      }
    }
    for (const event of input.events) {
      if (EVENT_KIND[event.kind] !== rule.kind) continue;
      if (rule.ticker !== "*" && rule.ticker !== event.ticker) continue;
      if (!scope.has(event.ticker)) continue;
      if (rule.kind === "filing" && rule.forms && event.form && !rule.forms.includes(event.form)) continue;
      push(
        rule,
        event.ticker,
        `${rule.id}:${event.id}`,
        `Ticq · ${labelFor(rule.kind)} · ${event.ticker}`,
        `${event.ticker}: ${labelFor(rule.kind)}${event.form ? ` (${event.form})` : ""}.`,
      );
    }
  }
  return out;
}

function labelFor(kind: AlertKind): string {
  switch (kind) {
    case "earnings":
      return "earnings update";
    case "rating_change":
      return "analyst rating change";
    case "insider":
      return "insider transaction";
    case "filing":
      return "new SEC filing";
    case "sentiment_shift":
      return "news sentiment shift";
    case "unusual_volume":
      return "unusual volume";
    default:
      return kind;
  }
}

/** Plain-English name for a stored rule, shown on the Alerts page. */
export function ruleLabel(
  rule: { kind: string; ticker: string; threshold?: number | string | null; forms?: string | null },
  userMove = 0.03,
): string {
  const who = rule.ticker === "*" ? "anything you hold or watch" : rule.ticker;
  const threshold = rule.threshold === null || rule.threshold === undefined || rule.threshold === "" ? undefined : Number(rule.threshold);
  switch (rule.kind) {
    case "pct_move": {
      const pct = rule.ticker === "*" ? userMove : (threshold ?? userMove);
      return `Big move: ${who} moves ${Math.round(pct * 1000) / 10}% or more in a day`;
    }
    case "news_impact":
      return `News that may matter: high-confidence stories about ${who}`;
    case "filing":
      return `Filings: ${rule.forms ? rule.forms.split(",").join(", ") : "new filings"} for ${who}`;
    case "earnings":
      return `Earnings: updates for ${who}`;
    case "price_above":
      return `Price alert: ${who} reaches ${threshold ?? "?"} or higher`;
    case "price_below":
      return `Price alert: ${who} falls to ${threshold ?? "?"} or lower`;
    case "unusual_volume":
      return `Unusual volume in ${who}`;
    default:
      return `${rule.kind.replace(/_/g, " ")}: ${who}`;
  }
}
