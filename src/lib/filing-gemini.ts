import "server-only";

import { all, get, run } from "./db";
import { groundedBullets, SECTION_TITLE, type SectionId } from "./engine/sec";
import { geminiEnabled, geminiModel, FALLBACK_GEMINI_MODEL } from "./summaries/gemini";
import { readSections, writeSections, type SectionDoc } from "./sec";

/**
 * Plain-English bullets for the Business, Risk Factors and MD&A sections of a 10-K or 10-Q. One Gemini request
 * per filing (all its sections together), made once and cached per accession number. Every bullet is checked:
 * a number that is not in the filing's own text, or any advice wording, drops the bullet. With no key, a rate
 * limit, or too few bullets surviving, the page shows the extracted opening text instead.
 * Own backoff (meta 'gemini_filing_backoff') and a daily cap, so it never crowds out the news summaries.
 */
const BACKOFF_KEY = "gemini_filing_backoff";
const BUDGET_KEY = "gemini_filing_budget";
export const FILINGS_PER_DAY = 25;
const MAX_ATTEMPTS = 3;

const SYSTEM = [
  "You explain sections of a company's SEC filing to beginner investors.",
  "For each section, write 3 to 6 bullets. Each bullet is one plain-English sentence under 30 words.",
  "Use ONLY facts stated in that section's text. Do not add numbers, names, dates, causes or forecasts that are not in the text.",
  "Keep important figures exactly as written in the text, as numerals with their $ or % signs.",
  "For risk factors, name the specific risks the company describes, most important first.",
  "No advice, no opinions, no predictions. Never say whether to buy, sell or hold. No first person. Do not mention item numbers.",
  "Return JSON only.",
].join(" ");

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

export async function summarizeFiling(accession: string, options: { timeoutMs?: number } = {}): Promise<FilingSummaryResult> {
  const doc = await readSections(accession);
  if (!doc || doc.status !== "ready" || doc.aiStatus !== "pending" || !doc.sources) return { status: "skipped", reason: "nothing to do" };
  if (!geminiEnabled()) return { status: "skipped", reason: "no key" };
  if (await backingOff()) return { status: "skipped", reason: "backoff" };
  if (!(await takeBudget())) return { status: "skipped", reason: "daily cap" };
  const ids = Object.keys(doc.sources) as SectionId[];
  const prompt = ids.map((id) => `Section id: ${id}\nTitle: ${SECTION_TITLE[id]}\nText:\n${doc.sources![id]}`).join("\n\n---\n\n");
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ role: "user", parts: [{ text: `Company filing: ${doc.form} filed ${doc.filed}.\n\n${prompt}` }] }],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 4096,
      responseMimeType: "application/json",
      responseSchema: {
        type: "ARRAY",
        items: { type: "OBJECT", properties: { id: { type: "STRING" }, bullets: { type: "ARRAY", items: { type: "STRING" } } }, required: ["id", "bullets"] },
      },
    },
  });
  let model = geminiModel();
  const attempts = (doc.aiAttempts ?? 0) + 1;
  for (let tries = 0; tries < 2; tries++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 40_000);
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
      if (!response.ok) {
        console.error(`filing summary: Gemini answered ${response.status}`);
        await setBackoff(response.status === 429 || response.status >= 500 ? 10 * 60_000 : 30 * 60_000);
        await writeSections(finish(doc, { aiAttempts: attempts, aiStatus: attempts >= MAX_ATTEMPTS ? "failed" : "pending" }));
        return { status: "failed", reason: `status ${response.status}` };
      }
      const json = (await response.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
      const text = (json.candidates?.[0]?.content?.parts ?? []).filter((part) => !part.thought).map((part) => part.text ?? "").join("");
      const rows = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as { id?: string; bullets?: unknown }[];
      const ai: Partial<Record<SectionId, string[]>> = {};
      for (const row of Array.isArray(rows) ? rows : []) {
        const id = row.id as SectionId;
        if (!ids.includes(id)) continue;
        const kept = groundedBullets(doc.sources![id] ?? "", row.bullets);
        // Fewer than two checked bullets is not a summary; the extracted text stays for that section.
        if (kept.length >= 2) ai[id] = kept;
      }
      const ok = Object.keys(ai).length > 0;
      await writeSections(finish(doc, { ai, model, aiAttempts: attempts, aiStatus: ok ? "done" : attempts >= MAX_ATTEMPTS ? "failed" : "pending" }));
      await setBackoff(null);
      return ok ? { status: "done", sections: Object.keys(ai).length } : { status: "failed", reason: "no grounded bullets" };
    } catch (error) {
      console.error(`filing summary: ${(error as Error).name === "AbortError" ? "timeout" : "bad response"}`);
      await setBackoff(5 * 60_000);
      await writeSections(finish(doc, { aiAttempts: attempts, aiStatus: attempts >= MAX_ATTEMPTS ? "failed" : "pending" }));
      return { status: "failed", reason: "timeout or bad response" };
    } finally {
      clearTimeout(timer);
    }
  }
  return { status: "failed", reason: "model not found" };
}

/** Cron: summarize filings that are still waiting (at most `max` requests per tick, one at a time). */
export async function summarizePendingFilings(max = 2): Promise<{ tried: number; done: number }> {
  const rows = await all<{ id: string }>(
    "select id from documents where kind = 'sec_sections' and json_extract(payload, '$.aiStatus') = 'pending' order by json_extract(payload, '$.at') limit ?",
    [max],
  ).catch(() => []);
  let done = 0;
  for (const row of rows) {
    const result = await summarizeFiling(row.id).catch(() => ({ status: "failed" as const }));
    if (result.status === "done") done++;
    else if (result.status === "skipped") break;
  }
  return { tried: rows.length, done };
}
