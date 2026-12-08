import { resolveTimeZone } from "./engine/time";

export function money(value: number, digits = 0): string {
  const abs = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${value < 0 ? "-" : ""}$${abs}`;
}

export function price(value: number): string {
  return money(value, value >= 1000 ? 0 : 2);
}

export function signedPct(value: number, digits = 1): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${(value * 100).toFixed(digits)}%`;
}

export function compact(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  return money(value, 0);
}

export function filingLabel(form: string, filedAt: string): string {
  const datePart = filedAt.slice(0, 10);
  const parsed = new Date(`${datePart}T00:00:00Z`);
  const pretty = Number.isNaN(parsed.getTime())
    ? datePart
    : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(parsed);
  const name = /^form\b/i.test(form) ? form : `Form ${form}`;
  return `${name} · ${pretty}`;
}

export function filingTitleIsRedundant(form: string, title: string): boolean {
  const escaped = form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^(?:form\\s+)?${escaped}\\s+filed\\b`, "i").test(title);
}

export function chartCloseLine(ticker: string, input: { sampleClose?: number; livePrice?: number | null }): string {
  if (input.livePrice != null) {
    return `${ticker} last traded at ${input.livePrice.toFixed(2)} on the live quote. The candles are sample history, not that live price. The line is the 20-day average of the sample closes.`;
  }
  const close = input.sampleClose == null ? "—" : String(input.sampleClose);
  return `${ticker} last closed at ${close} in this sample history. The line through the candles is the 20-day average of closes.`;
}

export function longDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: resolveTimeZone(timeZone),
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(date);
}
