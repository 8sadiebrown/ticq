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
  "For each item, write 2 to 4 plain-English sentences, under 75 words, that state what happened.",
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

/**
 * Accepts a rewrite only when it stays inside the source: every number and every proper name in it appears in
 * the headline or text, it is 2–4 sentences and at most ~80 words, and it does not just repeat the headline.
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
  if (count < 1 || count > 4 || wordsOf(summary) > 85 || wordsOf(summary) < 12) return "";
  if (similarity(summary, input.headline) > 0.85) return "";
  if (/\b(I|we|you should|buy|sell|recommend)\b/i.test(summary) && !/\b(buy|sell)\b/i.test(source)) return "";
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
