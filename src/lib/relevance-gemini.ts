import "server-only";

import { all, get, run } from "./db";
import { geminiEnabled, geminiModel, FALLBACK_GEMINI_MODEL } from "./summaries/gemini";
import type { GeminiLabel, RelevanceStory } from "./engine/relevance";

/**
 * Optional second opinion for the 7am Brief filter: Gemini labels stories "relevant" or "off-topic" once
 * each, cached in documents kind 'brief_rel'. The keyword scorer decides on its own when there is no label.
 * Uses its own backoff (meta 'gemini_rel_backoff') so it never delays the summary rewrites, and the other way round.
 */
const KIND = "brief_rel";
const BACKOFF_KEY = "gemini_rel_backoff";

export async function readBriefLabels(ids: string[]): Promise<Record<string, GeminiLabel>> {
  const unique = [...new Set(ids.filter(Boolean))].slice(0, 200);
  if (!unique.length) return {};
  try {
    const rows = await all<{ id: string; payload: string }>(
      `select id, payload from documents where kind = ? and id in (${unique.map(() => "?").join(",")})`,
      [KIND, ...unique],
    );
    const out: Record<string, GeminiLabel> = {};
    for (const row of rows) {
      const label = (JSON.parse(row.payload) as { label?: string }).label;
      if (label === "relevant" || label === "off-topic") out[row.id] = label;
    }
    return out;
  } catch {
    return {};
  }
}

const SYSTEM = [
  "You classify news stories for a finance app's morning brief.",
  "Label a story \"relevant\" only if it is about markets, the economy, companies or their business, central banks, interest rates, government policy or regulation that affects markets, earnings, commodities, or geopolitics with a clear market impact.",
  "Label it \"off-topic\" if it is about entertainment, celebrities, sports, lifestyle, crime, or politics with no market angle, or if its summary is boilerplate or about something other than its headline.",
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

export type ClassifyResult = { enabled: boolean; labeled: number; skipped?: string };

/** Labels up to `limit` stories that have no cached label yet, in one Gemini request. Never throws. */
export async function classifyBriefStories(stories: (RelevanceStory & { id: string })[], options: { limit?: number; timeoutMs?: number } = {}): Promise<ClassifyResult> {
  if (!geminiEnabled()) return { enabled: false, labeled: 0, skipped: "no key" };
  if (await backingOff()) return { enabled: true, labeled: 0, skipped: "backoff" };
  const known = await readBriefLabels(stories.map((s) => s.id));
  const todo = stories.filter((s) => !known[s.id]).slice(0, options.limit ?? 15);
  if (!todo.length) return { enabled: true, labeled: 0 };
  const prompt = todo.map((s, i) => `Item ${i + 1}\nid: ${s.id}\nheadline: ${s.headline}\nsummary: ${(s.summary ?? "").slice(0, 600)}`).join("\n\n");
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ role: "user", parts: [{ text: `Classify each item.\n\n${prompt}` }] }],
    generationConfig: {
      temperature: 0,
      responseMimeType: "application/json",
      responseSchema: {
        type: "ARRAY",
        items: { type: "OBJECT", properties: { id: { type: "STRING" }, label: { type: "STRING", enum: ["relevant", "off-topic"] } }, required: ["id", "label"] },
      },
    },
  });
  let model = geminiModel();
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 12_000);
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
        await setBackoff(response.status === 429 || response.status >= 500 ? 10 * 60_000 : 30 * 60_000);
        return { enabled: true, labeled: 0, skipped: `status ${response.status}` };
      }
      const json = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
      const rows = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as { id?: string; label?: string }[];
      let labeled = 0;
      const ids = new Set(todo.map((s) => s.id));
      for (const row of Array.isArray(rows) ? rows : []) {
        if (!row.id || !ids.has(row.id) || (row.label !== "relevant" && row.label !== "off-topic")) continue;
        await run("insert into documents (kind, id, payload) values (?, ?, ?) on conflict(kind, id) do update set payload = excluded.payload", [
          KIND,
          row.id,
          JSON.stringify({ label: row.label, model, at: new Date().toISOString() }),
        ]);
        labeled++;
      }
      await setBackoff(null);
      return { enabled: true, labeled };
    } catch {
      await setBackoff(5 * 60_000);
      return { enabled: true, labeled: 0, skipped: "timeout or bad response" };
    } finally {
      clearTimeout(timer);
    }
  }
  return { enabled: true, labeled: 0, skipped: "model not found" };
}
