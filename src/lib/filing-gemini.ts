import "server-only";

import { all, get, run } from "./db";
import type { SectionId } from "./engine/sec";
import { buildPrompt, checkBullets, checkMeans, feedbackFor, SUMMARY_VERSION, SYSTEM_PROMPT, type Rejection } from "./engine/sec-summary";
import { geminiEnabled, geminiModel, FALLBACK_GEMINI_MODEL } from "./summaries/gemini";
import { readSections, writeSections, type SectionDoc } from "./sec";

/**
 * Plain-English bullets for the Business, Risk Factors and MD&A sections of a 10-K or 10-Q, plus one educational
 * "what this means for you" sentence per section. One Gemini request per filing (all its sections together),
 * made once and cached per accession number. Each section has a fixed structure in the prompt. Every bullet is
 * checked (complete sentence, not generic boilerplate, not a duplicate, every number present in the filing text,
 * no advice); a section with too few good bullets gets one retry with feedback on what was wrong. With no key,
 * a rate limit, or too few bullets surviving, the page shows the extracted opening text instead.
 * Own backoff (meta 'gemini_filing_backoff') and a daily cap on requests, so it never crowds out the news summaries.
 */
const BACKOFF_KEY = "gemini_filing_backoff";
const BUDGET_KEY = "gemini_filing_budget";
export const FILINGS_PER_DAY = 50;
const MAX_ATTEMPTS = 3;
const GOOD = 3; // bullets a section needs on the first pass
const ENOUGH = 2; // bullets a section needs after the retry

async function backingOff(): Promise<boolean> {
  const row = await get<{ value: string }>("select value from meta where key = ?", [BACKOFF_KEY]).catch(() => undefined);
  if (!row) return false;
  try {
    return Date.parse((JSON.parse(row.value) as { until: string }).until) > Date.now();
  } catch {
    return false;
  }
}

async function setBackoff(ms: number | null) {
  if (ms === null) await run("delete from meta where key = ?", [BACKOFF_KEY]).catch(() => undefined);
  else await run("insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value", [BACKOFF_KEY, JSON.stringify({ until: new Date(Date.now() + ms).toISOString() })]).catch(() => undefined);
}

/** Takes one request from today's (UTC) allowance; false when it is used up. */
async function takeBudget(): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const row = await get<{ value: string }>("select value from meta where key = ?", [BUDGET_KEY]).catch(() => undefined);
  let used = 0;
  if (row) {
    try {
      const parsed = JSON.parse(row.value) as { day: string; used: number };
      if (parsed.day === day) used = parsed.used;
    } catch {
      used = 0;
    }
  }
  if (used >= FILINGS_PER_DAY) return false;
  await run("insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value", [BUDGET_KEY, JSON.stringify({ day, used: used + 1 })]).catch(() => undefined);
  return true;
}

export type FilingSummaryResult = { status: "done" | "failed" | "skipped"; reason?: string; sections?: number };

function finish(doc: SectionDoc, patch: Partial<SectionDoc>): SectionDoc {
  const next = { ...doc, ...patch };
  // The source text is only needed for the summary; once it is done (or given up on) it goes.
  if (next.aiStatus === "done" || next.aiStatus === "failed") delete next.sources;
  return next;
}

type Row = { id?: string; bullets?: unknown; means?: unknown };
type Call = { ok: true; rows: Row[]; model: string } | { ok: false; reason: string; status?: number };

async function callGemini(prompt: string, startModel: string, timeoutMs: number): Promise<Call> {
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 6000,
      responseMimeType: "application/json",
      responseSchema: {
        type: "ARRAY",
        items: { type: "OBJECT", properties: { id: { type: "STRING" }, bullets: { type: "ARRAY", items: { type: "STRING" } }, means: { type: "STRING" } }, required: ["id", "bullets", "means"] },
      },
    },
  });
  let model = startModel;
  for (let tries = 0; tries < 2; tries++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        signal: controller.signal,
        headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY!.trim() },
        body,
      });
      if (response.status === 404 && model !== FALLBACK_GEMINI_MODEL) {
        model = FALLBACK_GEMINI_MODEL;
        continue;
      }
      // An overloaded model (503) is retried once on the lighter fallback model before giving up.
      if ((response.status === 503 || response.status === 500) && model !== FALLBACK_GEMINI_MODEL && tries === 0) {
        console.error(`filing summary: ${model} answered ${response.status}, trying ${FALLBACK_GEMINI_MODEL}`);
        model = FALLBACK_GEMINI_MODEL;
        continue;
      }
      if (!response.ok) {
        console.error(`filing summary: Gemini answered ${response.status}`);
        return { ok: false, reason: `status ${response.status}`, status: response.status };
      }
      const json = (await response.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
      const text = (json.candidates?.[0]?.content?.parts ?? []).filter((part) => !part.thought).map((part) => part.text ?? "").join("");
      const rows = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as Row[];
      return { ok: true, rows: Array.isArray(rows) ? rows : [], model };
    } catch (error) {
      console.error(`filing summary: ${(error as Error).name === "AbortError" ? "timeout" : "bad response"}`);
      return { ok: false, reason: "timeout or bad response" };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, reason: "model not found" };
}

type Section = { bullets: string[]; means: string | null; rejected: Rejection[] };

function review(rows: Row[], sources: Partial<Record<SectionId, string>>, ids: SectionId[]): Partial<Record<SectionId, Section>> {
  const out: Partial<Record<SectionId, Section>> = {};
  for (const row of rows) {
    const id = row.id as SectionId;
    if (!ids.includes(id) || out[id]) continue;
    const { kept, rejected } = checkBullets(id, sources[id] ?? "", row.bullets);
    out[id] = { bullets: kept, means: checkMeans(row.means), rejected };
  }
  return out;
}

export async function summarizeFiling(accession: string, options: { timeoutMs?: number } = {}): Promise<FilingSummaryResult> {
  const doc = await readSections(accession);
  if (!doc || doc.status !== "ready" || doc.aiStatus !== "pending" || !doc.sources) return { status: "skipped", reason: "nothing to do" };
  if (doc.v !== SUMMARY_VERSION) return { status: "skipped", reason: "needs re-extraction" };
  if (!geminiEnabled()) return { status: "skipped", reason: "no key" };
  if (await backingOff()) return { status: "skipped", reason: "backoff" };
  if (!(await takeBudget())) return { status: "skipped", reason: "daily cap" };
  const sources = doc.sources;
  const ids = Object.keys(sources) as SectionId[];
  const company = doc.company || "the company";
  const attempts = (doc.aiAttempts ?? 0) + 1;
  const timeoutMs = options.timeoutMs ?? 40_000;
  const fail = async (reason: string, status?: number): Promise<FilingSummaryResult> => {
    await setBackoff(status === 429 || (status ?? 0) >= 500 ? 10 * 60_000 : status ? 30 * 60_000 : 5 * 60_000);
    await writeSections(finish(doc, { aiAttempts: attempts, aiStatus: attempts >= MAX_ATTEMPTS ? "failed" : "pending" }));
    return { status: "failed", reason };
  };

  const first = await callGemini(buildPrompt({ company, form: doc.form, filed: doc.filed, sections: ids.map((id) => ({ id, text: sources[id]! })) }), geminiModel(), timeoutMs);
  if (!first.ok) return fail(first.reason, first.status);
  let model = first.model;
  const result = review(first.rows, sources, ids);

  // One retry, only for sections with too few good bullets, telling the model what was wrong.
  const weak = ids.filter((id) => (result[id]?.bullets.length ?? 0) < GOOD);
  if (weak.length && (await takeBudget())) {
    const feedback = Object.fromEntries(weak.map((id) => [id, feedbackFor(result[id]?.rejected ?? [])])) as Partial<Record<SectionId, string>>;
    const second = await callGemini(buildPrompt({ company, form: doc.form, filed: doc.filed, sections: weak.map((id) => ({ id, text: sources[id]! })), feedback }), model, timeoutMs);
    if (second.ok) {
      model = second.model;
      const again = review(second.rows, sources, weak);
      for (const id of weak) {
        const retry = again[id];
        if (retry && retry.bullets.length > (result[id]?.bullets.length ?? 0)) result[id] = { ...retry, means: retry.means ?? result[id]?.means ?? null };
      }
    }
  }

  const ai: Partial<Record<SectionId, string[]>> = { ...doc.ai };
  const means: Partial<Record<SectionId, string>> = { ...doc.means };
  const remaining: Partial<Record<SectionId, string>> = {};
  let fresh = 0;
  for (const id of ids) {
    const section = result[id];
    if (section && section.bullets.length >= ENOUGH) {
      ai[id] = section.bullets;
      if (section.means) means[id] = section.means;
      else delete means[id];
      fresh++;
    } else remaining[id] = sources[id];
  }
  const notes: NonNullable<SectionDoc["notes"]> = {};
  for (const id of ids) notes[id] = { kept: result[id]?.bullets.length ?? 0, rejected: (result[id]?.rejected ?? []).slice(0, 6).map((item) => `${item.reason}: ${item.bullet.slice(0, 110)}`) };
  const left = Object.keys(remaining).length;
  const status = !left ? "done" : attempts >= MAX_ATTEMPTS ? "failed" : "pending";
  // Sections that failed keep their old summary (if any) and are tried again on a later pass.
  await writeSections(finish(doc, { ai, means, model, aiAttempts: attempts, aiStatus: status, notes, sources: left ? remaining : undefined }));
  if (fresh) await setBackoff(null);
  return fresh ? { status: "done", sections: fresh } : { status: "failed", reason: "no usable bullets" };
}

/** Cron: summarize filings that are still waiting (at most `max` per tick, one at a time). */
export async function summarizePendingFilings(max = 2): Promise<{ tried: number; done: number }> {
  const rows = await all<{ id: string }>(
    "select id from documents where kind = 'sec_sections' and json_extract(payload, '$.aiStatus') = 'pending' and json_extract(payload, '$.v') = ? order by json_extract(payload, '$.at') limit ?",
    [SUMMARY_VERSION, max],
  ).catch(() => []);
  let done = 0;
  for (const row of rows) {
    const result = await summarizeFiling(row.id).catch(() => ({ status: "failed" as const }));
    if (result.status === "done") done++;
    else if (result.status === "skipped") break;
  }
  return { tried: rows.length, done };
}
