import type { FetchLike } from "./fetcher";
import { sentences, similarity, tidy } from "./extract";

/**
 * Optional rewrite step: turns the extracted snippets/opening lines into a clean 2–4 sentence summary with
 * Google's Gemini API (free tier). Only runs when GEMINI_API_KEY is set. Strictly grounded: the prompt allows
 * only facts in the given text, and every rewrite is checked here (numbers, names, length) before it is used.
 * If a rewrite fails a check, or the input is too thin, the extracted text stays.
 */

/** Current fast, low-cost model (ai.google.dev/gemini-api/docs/models). Override with GEMINI_MODEL. */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
/** Used if the default model id is ever rejected as unknown. */
export const FALLBACK_GEMINI_MODEL = "gemini-3.1-flash-lite";
/** Inputs shorter than this are kept as they are: nothing to rewrite. */
export const MIN_INPUT_WORDS = 20;

export type RewriteInput = { id: string; headline: string; text: string };
export type RewriteOutput = { id: string; summary: string };

const SYSTEM = [
  "You rewrite news snippets into short summaries for a finance news app.",
  "For each item, write 2 to 4 plain-English sentences, under 95 words, that state what happened.",
  "Keep the key specifics from the text: prices (for example Brent at $89.89 a barrel), percentages, dollar amounts, interest rates, dates, and the named companies or tickers involved.",
  "If the text gives several prices or figures, include them, in the order they appear, and always keep at least the first two.",
  "Write figures as numerals exactly as in the text ($89.89, 1.9%, $25 billion), never spelled out in words.",
  "Use ONLY facts stated in that item's headline and text. Do not add numbers, names, dates, causes, forecasts, or context that are not in the text.",
  "No opinions, no advice, no hype, no questions, no first person. Do not start with 'The article' or 'This story'.",
  "If the text is cut off (ends with …), summarize only what is complete.",
  "Return JSON only.",
].join(" ");

export function geminiModel(env: Record<string, string | undefined> = process.env): string {
  const chosen = (env.GEMINI_MODEL ?? "").trim();
  return /^[a-z0-9.\-]+$/i.test(chosen) ? chosen : DEFAULT_GEMINI_MODEL;
}

export function geminiEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim());
}

function wordsOf(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function numbersIn(text: string): string[] {
  return (text.replace(/,(?=\d{3}\b)/g, "").match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n)));
}

/** Capitalized words that look like names (not sentence starts). */
function namesIn(text: string): string[] {
  const out: string[] = [];
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const words = sentence.split(/\s+/).slice(1);
    for (const word of words) {
      const clean = word.replace(/[^A-Za-z'’-]/g, "");
      if (/^[A-Z][a-z]{2,}/.test(clean)) out.push(clean.replace(/['’]s$/, "").toLowerCase());
    }
  }
  return out;
}

/** Longest rewrite accepted, in words. */
export const MAX_REWRITE_WORDS = 100;

const SCALE_WORDS: Record<string, string> = {
  thousand: "k", k: "k",
  million: "m", mn: "m", mln: "m", m: "m",
  billion: "b", bn: "b", bln: "b", b: "b",
  trillion: "t", tn: "t", t: "t",
};
const CURRENCY_WORDS: [RegExp, string][] = [
  [/\b(?:us\s+)?dollars?\b/gi, "$"],
  [/\beuros?\b/gi, "€"],
  [/\b(?:pounds?\s+sterling|pounds?)\b/gi, "£"],
  [/\byen\b/gi, "¥"],
];
const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const NUMBER_WORD = `(?:${[...Object.keys(ONES), ...Object.keys(TENS)].join("|")})`;

/** "twenty-five" → "25", "six" → "6". Leaves anything else alone. */
function wordsToDigits(text: string): string {
  const re = new RegExp(`\\b(${NUMBER_WORD})(?:[- ](${Object.keys(ONES).slice(1, 10).join("|")}))?\\b`, "gi");
  return text.replace(re, (match, first: string, second?: string) => {
    const a = first.toLowerCase();
    const base = TENS[a] ?? ONES[a];
    if (base === undefined) return match;
    if (second) {
      if (TENS[a] === undefined) return match;
      return String(base + ONES[second.toLowerCase()]);
    }
    return String(base);
  });
}

/**
 * Normalizes figures so "$25 billion", "$25bn" and "twenty-five billion dollars" compare equal, and
 * "1.90%" equals "1.9%". Lowercases, removes thousands separators, and joins a number to its scale word.
 */
function normalizeFigures(text: string): string {
  let out = tidy(text).toLowerCase().replace(/(\d),(?=\d{3}\b)/g, "");
  out = wordsToDigits(out);
  // "25 million dollars" → "$25 million" (a trailing currency word moves in front of its amount).
  out = out.replace(/(\d+(?:\.\d+)?(?:\s+(?:thousand|million|billion|trillion|bn|mn|tn))?)\s+(us\s+dollars?|dollars?|euros?|pounds?(?:\s+sterling)?|yen)\b/gi, (_, amount: string, word: string) => {
    const w = word.toLowerCase();
    const symbol = w.includes("dollar") ? "$" : w.includes("euro") ? "€" : w.includes("pound") ? "£" : "¥";
    return `${symbol}${amount}`;
  });
  out = out.replace(/([$£€¥])(\s?\d+(?:\.\d+)?(?:\s*(?:thousand|million|billion|trillion))?)(\s+(?:to|and)\s+)(?![$£€¥])(\d)/gi, "$1$2$3$1$4");
  out = out.replace(/(?<![$£€¥\d.])(\d+(?:\.\d+)?(?:\s*(?:thousand|million|billion|trillion))?)(\s+(?:to|and)\s+)([$£€¥])(\d)/gi, "$3$1$2$3$4");
  for (const [pattern, symbol] of CURRENCY_WORDS) out = out.replace(pattern, symbol);
  out = out.replace(/\bpercent(?:age)?\b/g, "%").replace(/\bper cent\b/g, "%");
  out = out.replace(/(\d)\s*-\s*(thousand|million|billion|trillion|bn|mn|tn|mln|bln)\b/g, "$1 $2");
  out = out.replace(/(\d(?:\.\d+)?)\s+(thousand|million|billion|trillion|bn|mn|tn|mln|bln|[kmbt])\b(?=\s|$|[^a-z])/g, (_, n: string, scale: string) => `${n}${SCALE_WORDS[scale] ?? scale}`);
  out = out.replace(/(\d(?:\.\d+)?)\s+%/g, "$1%");
  out = out.replace(/(\d)\.0+(?=\D|$)/g, "$1");
  return out;
}

type Figure = { key: string; index: number };

/** Prices, money amounts and percentages in reading order (dates, counts and years are not included). */
export function importantFigures(text: string): string[] {
  const norm = normalizeFigures(text);
  const found: Figure[] = [];
  const money = /(?:us|a|c|hk|nz|s)?[$£€¥]\s?\d+(?:\.\d+)?[kmbt]?\b/g;
  const percent = /\b\d+(?:\.\d+)?%/g;
  const scaled = /\b\d+(?:\.\d+)?[kmbt]\b/g;
  for (const re of [money, percent, scaled]) {
    for (const match of norm.matchAll(re)) {
      const key = match[0].replace(/\s+/g, "").replace(/^(us|a|c|hk|nz|s)(?=[$£€¥])/, "");
      // "$25b" already covered by money; plain "25b" is a scaled amount.
      if (re === scaled && /[$£€¥]\s?$/.test(norm.slice(Math.max(0, match.index - 2), match.index))) continue;
      found.push({ key, index: match.index });
    }
  }
  found.sort((a, b) => a.index - b.index);
  const seen = new Set<string>();
  return found.map((f) => f.key).filter((key) => (seen.has(key) ? false : (seen.add(key), true)));
}

function figurePresent(figure: string, rewrite: string): boolean {
  const escaped = figure.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\d.])${escaped}(?![\\d]|[kmbt]\\b)`).test(rewrite);
}

/**
 * True when a rewrite keeps the important figures of the source: all of them when the source has two or
 * fewer, otherwise both of the first two and at least most (two thirds) of them.
 */
export function keepsFigures(source: string, rewrite: string): boolean {
  const figures = importantFigures(source);
  if (!figures.length) return true;
  const norm = normalizeFigures(rewrite);
  const kept = figures.map((f) => figurePresent(f, norm));
  if (figures.length <= 2) return kept.every(Boolean);
  if (!kept[0] || !kept[1]) return false;
  return kept.filter(Boolean).length >= Math.ceil((figures.length * 2) / 3);
}

/**
 * Accepts a rewrite only when it stays inside the source: every number and every proper name in it appears in
 * the headline or text, it is 2–4 sentences and at most 100 words, it does not just repeat the headline, and
 * it keeps the source's prices, percentages and money amounts.
 */
export function groundedRewrite(input: RewriteInput, output: string): string {
  const summary = tidy(output).replace(/^["“]|["”]$/g, "").trim();
  if (!summary) return "";
  const source = `${input.headline} ${input.text}`;
  const known = new Set(numbersIn(source));
  if (numbersIn(summary).some((n) => !known.has(n))) return "";
  const sourceLower = source.toLowerCase();
  if (namesIn(summary).some((name) => !sourceLower.includes(name.replace(/['’]s$/, "")))) return "";
  const count = sentences(summary).length;
  if (count < 1 || count > 4 || wordsOf(summary) > MAX_REWRITE_WORDS || wordsOf(summary) < 12) return "";
  if (similarity(summary, input.headline) > 0.85) return "";
  if (/\b(I|we|you should|buy|sell|recommend)\b/i.test(summary) && !/\b(buy|sell)\b/i.test(source)) return "";
  if (!keepsFigures(source, summary)) return "";
  return summary;
}

export function rewriteRequest(items: RewriteInput[]) {
  const prompt = items.map((item, index) => `Item ${index + 1}\nid: ${item.id}\nheadline: ${item.headline}\ntext: ${item.text}`).join("\n\n");
  return {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ role: "user", parts: [{ text: `Summarize each item.\n\n${prompt}` }] }],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 4096,
      responseMimeType: "application/json",
      responseSchema: {
        type: "ARRAY",
        items: { type: "OBJECT", properties: { id: { type: "STRING" }, summary: { type: "STRING" } }, required: ["id", "summary"] },
      },
    },
  };
}

export type GeminiCall =
  | { ok: true; outputs: RewriteOutput[]; model: string }
  | { ok: false; status: number; retryAfterMs: number | null; message: string; model: string };

function retryDelayMs(body: unknown): number | null {
  const details = (body as { error?: { details?: { retryDelay?: string }[] } })?.error?.details ?? [];
  for (const detail of details) {
    const match = /^(\d+(?:\.\d+)?)s$/.exec(detail.retryDelay ?? "");
    if (match) return Math.ceil(Number(match[1]) * 1000);
  }
  return null;
}

/** One batched generateContent call. Never throws; the key goes in a header, never in a URL or a log. */
export async function callGemini(items: RewriteInput[], options: { apiKey: string; model: string; fetcher?: FetchLike; timeoutMs?: number }): Promise<GeminiCall> {
  const fetcher = options.fetcher ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000);
  try {
    const response = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.model)}:generateContent`, {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json", "x-goog-api-key": options.apiKey },
      body: JSON.stringify(rewriteRequest(items)),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const message = String((body as { error?: { message?: string } })?.error?.message ?? response.statusText).slice(0, 200);
      return { ok: false, status: response.status, retryAfterMs: retryDelayMs(body), message, model: options.model };
    }
    const parts = (body as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] })?.candidates?.[0]?.content?.parts ?? [];
    const text = parts.filter((part) => !part.thought && part.text).map((part) => part.text).join("");
    const parsed = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as unknown;
    const outputs = (Array.isArray(parsed) ? parsed : [])
      .filter((row): row is RewriteOutput => Boolean(row) && typeof row.id === "string" && typeof row.summary === "string");
    return { ok: true, outputs, model: options.model };
  } catch (error) {
    return { ok: false, status: 0, retryAfterMs: null, message: (error as Error).name === "AbortError" ? "timeout" : "bad response", model: options.model };
  } finally {
    clearTimeout(timer);
  }
}
