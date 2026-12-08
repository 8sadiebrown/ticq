import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { currentUser } from "@/lib/auth";
import { synthesizeSpeech } from "@/lib/tts/eleven";
import { getTodaysBriefAudio } from "@/lib/tts/brief-audio";
import { ttsSettings } from "@/lib/engine/brief-audio";

/**
 * GET: where to find today's shared brief audio. { mode: "audio", url } when it exists, otherwise
 * { mode: "speech" } and the app reads the text with the phone's own voice.
 */
export async function GET() {
  const audio = await getTodaysBriefAudio();
  if (!audio) return Response.json({ mode: "speech" });
  return Response.json({ mode: "audio", url: audio.url }, { headers: { "Cache-Control": "private, max-age=60" } });
}

/**
 * POST { text }: one-off text to speech with an on-disk cache. Spends credits per new text, so it needs a
 * signed-in user AND both TTS_ENABLED=true and TTS_ADHOC=true. Normal use goes through the daily brief.
 */
export async function POST(request: Request) {
  const env = process.env;
  const settings = ttsSettings(env);
  if (env.TTS_ENABLED !== "true" || env.TTS_ADHOC !== "true" || !settings.apiKey) return Response.json({ mode: "speech" });
  if (!(await currentUser())) return Response.json({ mode: "speech" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { text?: string };
  const text = (body.text || "").slice(0, 1500);
  if (!text) return Response.json({ mode: "speech" });
  const hash = createHash("sha256").update(`${settings.voiceId}|${settings.model}|${text}`).digest("hex").slice(0, 24);
  const dir = path.join(env.TTS_CACHE_DIR || path.join(os.tmpdir(), "ticq-audio"));
  const file = path.join(dir, `${hash}.mp3`);
  try {
    if (!fs.existsSync(file)) {
      const bytes = await synthesizeSpeech({ text, ...settings });
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, bytes);
    }
    return new Response(fs.readFileSync(file), { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=31536000" } });
  } catch {
    return Response.json({ mode: "speech" });
  }
}
