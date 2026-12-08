import Link from "next/link";
import { RANGES, RANGE_LABEL, rangeChange, type Bar, type Range } from "@/lib/engine/series";
import { getChart } from "@/lib/twelvedata";
import { signedPct } from "@/lib/format";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function clock(t: string): string {
  const [hh, mm] = t.slice(11, 16).split(":").map(Number);
  if (!Number.isFinite(hh)) return "";
  return `${hh % 12 || 12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`;
}

function day(t: string): string {
  const [, m, d] = t.slice(0, 10).split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

function label(t: string, range: Range): string {
  if (range === "1D") return clock(t);
  if (range === "1W") return `${day(t)}`;
  return `${day(t)}${range === "1Y" || range === "6M" ? `, ${t.slice(0, 4)}` : ""}`;
}

function price(value: number): string {
  return value >= 1000 ? value.toLocaleString("en-US", { maximumFractionDigits: 0 }) : value.toFixed(2);
}

/** A line chart of real closes. Server-rendered SVG: no client code, no invented points. Labels are plain HTML so they stay readable on a phone. */
export function PriceChart({ bars, range, name }: { bars: Bar[]; range: Range; name: string }) {
  const width = 640;
  const height = 220;
  const pad = 10;
  const closes = bars.map((bar) => bar.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || max * 0.01 || 1;
  const x = (index: number) => (index / Math.max(1, bars.length - 1)) * width;
  const y = (value: number) => pad + ((max - value) / span) * (height - pad * 2);
  const line = closes.map((value, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)} ${y(value).toFixed(1)}`).join(" ");
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  const change = rangeChange(bars);
  const up = (change?.pct ?? 0) >= 0;
  const color = up ? "var(--up)" : "var(--down)";
  return (
    <figure className="price-figure">
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={`${name} price over ${RANGE_LABEL[range]}: ${price(closes[0])} to ${price(closes[closes.length - 1])}`} className="price-chart">
        <path d={area} fill={color} opacity="0.1" />
        <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="price-axis small faint">
        <span>{label(bars[0].t, range)}</span>
        <span className="num">Low {price(min)} · High {price(max)}</span>
        <span>{label(bars[bars.length - 1].t, range)}</span>
      </figcaption>
    </figure>
  );
}

export function RangePills({ range, href }: { range: Range; href: (range: Range) => string }) {
  return (
    <div className="range-pills" role="group" aria-label="Chart range">
      {RANGES.map((item) => (
        <Link key={item} href={href(item)} scroll={false} className={item === range ? "pill on" : "pill"} aria-current={item === range ? "true" : undefined}>{item}</Link>
      ))}
    </div>
  );
}

export function ChartUnavailable({ ticker, reason }: { ticker: string; reason?: string }) {
  return (
    <div className="chart-empty" role="status">
      <strong>Chart unavailable</strong>
      <span className="muted">{reason ?? `We couldn't load price history for ${ticker} right now.`} No chart is better than a made-up one, so Ticq shows nothing here.</span>
    </div>
  );
}

function stamp(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** The chart block for one ticker and range: range pills, the chart (or a clear unavailable state) and its source line. */
export async function StockChart({ ticker, range, href, name }: { ticker: string; range: Range; href: (range: Range) => string; name?: string }) {
  const chart = await getChart(ticker, range);
  const change = chart.state === "unavailable" ? null : rangeChange(chart.bars);
  const last = chart.bars.at(-1);
  return (
    <div className="stock-chart">
      <div className="chart-head">
        <RangePills range={range} href={href} />
        {change ? <span className={`num strong ${change.pct >= 0 ? "up" : "down"}`}>{signedPct(change.pct)} <span className="faint small">{range === "1D" ? "today" : `over ${RANGE_LABEL[range]}`}</span></span> : null}
      </div>
      {chart.state === "unavailable" ? (
        <ChartUnavailable ticker={ticker} reason={chart.reason} />
      ) : (
        <>
          <PriceChart bars={chart.bars} range={range} name={name ?? ticker} />
          <p className="faint small chart-source">
            Real prices from Twelve Data{last ? `, through ${last.t.length > 10 ? `${day(last.t)} ${clock(last.t)}` : day(last.t)} ET` : ""}.
            {chart.state === "stale" ? ` Showing the last saved history (updated ${stamp(chart.fetchedAt)} ET); a refresh isn't available right now.` : ""}
          </p>
        </>
      )}
    </div>
  );
}
