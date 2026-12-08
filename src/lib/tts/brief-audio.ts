import "server-only";

import { put } from "@vercel/blob";
import { cleanCopy } from "../copy";
import { firstSentences } from "../summaries/extract";
import { database, get } from "../db";
import { BRIEF_AUDIO_ZONE, type Env } from "../engine/brief-audio";
import { localDateKeyInZone } from "../engine/time";
import { loadSharedStories } from "../world";
import { filterBriefStories } from "../engine/relevance";
import { readBriefLabels } from "../relevance-gemini";
import { synthesizeSpeech } from "./eleven";
import { ensureBriefAudio, type BriefAudioRecord, type BriefAudioStore, type PipelineResult } from "./pipeline";

const KIND = "brief_audio";

const dbStore: BriefAudioStore = {
  async get(dateKey) {
    const row = await get<{ payload: string }>("select payload from documents where kind = ? and id = ?", [KIND, dateKey]);
    return row ? (JSON.parse(row.payload) as BriefAudioRecord) : null;
  },
  async claim(dateKey, next, reclaim) {
    const payload = JSON.stringify(next);
    const created = await database().execute({
      sql: "insert into documents (kind, id, payload) values (?, ?, ?) on conflict(kind, id) do nothing",
      args: [KIND, dateKey, payload],
    });
    if (created.rowsAffected === 1) return true;
    // The day already has a row. Take it over only if the last try failed, or died mid-way, and tries remain.
    const taken = await database().execute({
      sql: `update documents set payload = ? where kind = ? and id = ?
            and json_extract(payload, '$.attempts') < ?
            and (json_extract(payload, '$.status') = 'failed'
                 or (json_extract(payload, '$.status') = 'generating' and json_extract(payload, '$.startedAt') < ?))`,
      args: [payload, KIND, dateKey, reclaim.maxAttempts, reclaim.staleBefore],
    });
    return taken.rowsAffected === 1;
  },
  async save(dateKey, record) {
    await database().execute({
      sql: "insert into documents (kind, id, payload) values (?, ?, ?) on conflict(kind, id) do update set payload = excluded.payload",
      args: [KIND, dateKey, JSON.stringify(record)],
    });
  },
};

/** Today's (New York date) shared brief audio, if it has been made. Cheap: one row read, no Blob call. */
export async function getTodaysBriefAudio(now = new Date()): Promise<{ url: string; script: string; characters: number } | null> {
  const record = await dbStore.get(localDateKeyInZone(now, BRIEF_AUDIO_ZONE));
  if (record?.status !== "ready" || !record.url || !record.script) return null;
  return { url: record.url, script: record.script, characters: record.characters ?? record.script.length };
}

/** Called from the cron tick. Safe to call every tick: it does nothing unless it is time and the flag is on. */
export async function runBriefAudioTick(env: Env = process.env, now = new Date()): Promise<PipelineResult> {
  return ensureBriefAudio({
    env,
    now,
    store: dbStore,
    // Only market-relevant stories with a summary that matches the headline go into the 7am script.
    loadStories: async () => {
      const shared = await loadSharedStories();
      const labels = await readBriefLabels(shared.map((story) => story.id)).catch(() => ({}));
      return filterBriefStories(shared, labels).map((story) => {
        const live = Boolean((story as { live?: boolean }).live);
        // A live headline is read with the first two sentences of its summary, never a placeholder about where it came from.
        return { headline: story.headline, takeaway: live ? firstSentences(cleanCopy(story.summary), 2) : story.takeaway, meansForYou: story.meansForYou, live };
      });
    },
    synthesize: synthesizeSpeech,
    upload: async (pathname, bytes) => {
      const blob = await put(pathname, bytes, { access: "public", contentType: "audio/mpeg", addRandomSuffix: true, cacheControlMaxAge: 31536000 });
      return blob.url;
    },
  });
}
