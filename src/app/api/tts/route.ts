import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ttsConfigured } from "@/lib/engine/providers";

export async function POST(request: Request) {
  const body = (await request.json()) as { text?: string };
  const text = (body.text || "").slice(0, 4000);
  if (!text) return Response.json({ mode: "speech" });
  if (!ttsConfigured(process.env)) return Response.json({ mode: "speech" });
  const key = process.env.TTS_API_KEY || process.env.LLM_API_KEY || process.env.OPENAI_API_KEY;
  const base = (process.env.TTS_BASE_URL || process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  if (!key) return Response.json({ mode: "speech" });
  const hash = createHash("sha256").update(text).digest("hex").slice(0, 24);
  const dir = path.join(process.cwd(), "data", "audio");
  const file = path.join(dir, `${hash}.mp3`);
  if (!fs.existsSync(file)) {
    const response = await fetch(`${base}/audio/speech`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: process.env.TTS_MODEL || "tts-1", voice: process.env.TTS_VOICE || "alloy", input: text }),
    });
    if (!response.ok) return Response.json({ mode: "speech" });
    const bytes = Buffer.from(await response.arrayBuffer());
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, bytes);
  }
  const audio = fs.readFileSync(file);
  return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "public, max-age=31536000" } });
}
