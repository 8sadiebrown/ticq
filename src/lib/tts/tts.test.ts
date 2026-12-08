import { describe, expect, it, vi } from "vitest";
import { synthesizeSpeech, TtsError } from "./eleven";
import { ensureBriefAudio, type BriefAudioRecord, type BriefAudioStore, type PipelineDeps } from "./pipeline";

const AUDIO = Buffer.alloc(4000, 1);
const okFetch = () => vi.fn(async () => new Response(AUDIO, { status: 200 }));

describe("synthesizeSpeech", () => {
  it("sends the key in a header, the chosen voice and model, and returns the bytes", async () => {
    const fetchImpl = okFetch();
    const bytes = await synthesizeSpeech({ text: "Hello there.", apiKey: "secret-key", voiceId: "voice123", model: "eleven_v4", fetchImpl });
    expect(bytes.length).toBe(4000);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/v1/text-to-speech/voice123");
    expect((init.headers as Record<string, string>)["xi-api-key"]).toBe("secret-key");
    expect(String(url)).not.toContain("secret-key");
    expect(JSON.parse(init.body as string)).toMatchObject({ text: "Hello there.", model_id: "eleven_v4" });
  });
  it("joins the pieces of long text", async () => {
    const fetchImpl = okFetch();
    const text = Array.from({ length: 900 }, (_, i) => `Sentence ${i}.`).join(" ");
    const bytes = await synthesizeSpeech({ text, apiKey: "k", voiceId: "v", model: "eleven_v4", fetchImpl });
    expect(fetchImpl.mock.calls.length).toBeGreaterThan(1);
    expect(bytes.length).toBe(4000 * fetchImpl.mock.calls.length);
  });
  it("throws a TtsError with the status instead of returning a broken file", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ detail: { status: "payment_required" } }), { status: 402 }));
    await expect(synthesizeSpeech({ text: "Hi.", apiKey: "k", voiceId: "v", model: "m", fetchImpl })).rejects.toMatchObject({ status: 402 });
    await expect(synthesizeSpeech({ text: "Hi.", apiKey: "k", voiceId: "v", model: "m", fetchImpl })).rejects.toBeInstanceOf(TtsError);
  });
});

function memoryStore(): BriefAudioStore & { rows: Map<string, BriefAudioRecord> } {
  const rows = new Map<string, BriefAudioRecord>();
  return {
    rows,
    async get(key) {
      return rows.get(key) ?? null;
    },
    async claim(key, next, reclaim) {
      const row = rows.get(key);
      if (!row) {
        rows.set(key, next);
        return true;
      }
      const stale = row.status === "generating" && row.startedAt < reclaim.staleBefore;
      if (row.attempts < reclaim.maxAttempts && (row.status === "failed" || stale)) {
        rows.set(key, next);
        return true;
      }
      return false;
    },
    async save(key, record) {
      rows.set(key, record);
    },
  };
}

const ON = { TTS_ENABLED: "true", ELEVENLABS_API_KEY: "k", BLOB_READ_WRITE_TOKEN: "b", ELEVENLABS_MODEL: "eleven_flash_v2_5" };
// 2026-12-08 07:00 in New York is 12:00 UTC (winter, UTC-5).
const SEVEN_AM = new Date("2026-12-08T12:00:00Z");
const stories = [{ headline: "Oil slips", takeaway: "Oil fell overnight.", meansForYou: "Cheaper fuel can help airlines." }];

function deps(overrides: Partial<Omit<PipelineDeps, "store">> = {}) {
  return {
    env: ON,
    store: memoryStore(),
    loadStories: vi.fn(async () => stories),
    synthesize: vi.fn(async () => AUDIO),
    upload: vi.fn(async (pathname: string) => `https://blob.example/${pathname}`),
    now: SEVEN_AM,
    ...overrides,
  };
}

describe("ensureBriefAudio", () => {
  it("does nothing, and spends nothing, while TTS_ENABLED is not true", async () => {
    const d = deps({ env: { ...ON, TTS_ENABLED: undefined } });
    expect(await ensureBriefAudio(d)).toEqual({ status: "off" });
    expect(d.synthesize).not.toHaveBeenCalled();
    expect(d.loadStories).not.toHaveBeenCalled();
  });
  it("waits for the morning window", async () => {
    const early = deps({ now: new Date("2026-12-08T11:00:00Z") }); // 6:00am ET
    const late = deps({ now: new Date("2026-12-08T17:00:00Z") }); // 12:00pm ET
    expect((await ensureBriefAudio(early)).status).toBe("too-early");
    expect((await ensureBriefAudio(late)).status).toBe("too-late");
    expect(early.synthesize).not.toHaveBeenCalled();
    expect(late.synthesize).not.toHaveBeenCalled();
  });
  it("makes the day's audio once and never regenerates it", async () => {
    const d = deps();
    const first = await ensureBriefAudio(d);
    expect(first).toMatchObject({ status: "generated", dateKey: "2026-12-08" });
    expect(d.upload).toHaveBeenCalledWith("brief-audio/2026-12-08.mp3", AUDIO);
    expect(d.store.rows.get("2026-12-08")).toMatchObject({ status: "ready", url: "https://blob.example/brief-audio/2026-12-08.mp3" });
    expect((await ensureBriefAudio(d)).status).toBe("exists");
    expect((await ensureBriefAudio({ ...d, now: new Date("2026-12-08T13:30:00Z") })).status).toBe("exists");
    expect(d.synthesize).toHaveBeenCalledTimes(1);
  });
  it("lets only one of two simultaneous ticks generate", async () => {
    const d = deps();
    const results = await Promise.all([ensureBriefAudio(d), ensureBriefAudio(d)]);
    expect(results.map((r) => r.status).sort()).toEqual(["busy", "generated"]);
    expect(d.synthesize).toHaveBeenCalledTimes(1);
  });
  it("records a failure, retries on a later tick, and gives up after three tries", async () => {
    const d = deps({ synthesize: vi.fn(async () => { throw new Error("ElevenLabs returned 402"); }) });
    expect((await ensureBriefAudio(d)).status).toBe("failed");
    expect(d.store.rows.get("2026-12-08")).toMatchObject({ status: "failed", attempts: 1 });
    expect((await ensureBriefAudio(d)).status).toBe("failed");
    expect((await ensureBriefAudio(d)).status).toBe("failed");
    expect((await ensureBriefAudio(d)).status).toBe("gave-up");
    expect(d.synthesize).toHaveBeenCalledTimes(3);
  });
  it("takes over a run that died halfway, but not one that is still fresh", async () => {
    const d = deps();
    d.store.rows.set("2026-12-08", { status: "generating", attempts: 1, startedAt: new Date(SEVEN_AM.getTime() - 60_000).toISOString() });
    expect((await ensureBriefAudio(d)).status).toBe("busy");
    d.store.rows.set("2026-12-08", { status: "generating", attempts: 1, startedAt: new Date(SEVEN_AM.getTime() - 30 * 60_000).toISOString() });
    expect((await ensureBriefAudio(d)).status).toBe("generated");
  });
  it("estimates credits from the model that was used", async () => {
    const d = deps();
    const result = await ensureBriefAudio(d);
    expect(result.status === "generated" && result.estimatedCredits).toBe(Math.ceil((result.status === "generated" ? result.characters : 0) * 0.5));
  });
});
