import {
  AUDIO_WINDOW_END_MINUTE,
  MAX_AUDIO_ATTEMPTS,
  BRIEF_AUDIO_ZONE,
  briefAudioGenerationOn,
  buildSharedBriefScript,
  estimateCredits,
  inAudioWindow,
  ttsSettings,
  type AudioStory,
  type Env,
} from "../engine/brief-audio";
import { localDateKeyInZone, zonedParts } from "../engine/time";

export type BriefAudioRecord = {
  status: "generating" | "ready" | "failed";
  attempts: number;
  startedAt: string;
  url?: string;
  script?: string;
  characters?: number;
  estimatedCredits?: number;
  model?: string;
  voiceId?: string;
  error?: string;
};

/** Where the per-day records live. The real one is a table row; tests use a Map. */
export interface BriefAudioStore {
  get(dateKey: string): Promise<BriefAudioRecord | null>;
  /** Atomically takes the day. Returns false when another run already has it or it is done. */
  claim(dateKey: string, next: BriefAudioRecord, reclaim: { staleBefore: string; maxAttempts: number }): Promise<boolean>;
  save(dateKey: string, record: BriefAudioRecord): Promise<void>;
}

export type PipelineDeps = {
  env: Env;
  store: BriefAudioStore;
  loadStories: () => Promise<AudioStory[]>;
  synthesize: (input: { text: string; apiKey: string; voiceId: string; model: string }) => Promise<Buffer>;
  upload: (pathname: string, bytes: Buffer) => Promise<string>;
  now?: Date;
};

export type PipelineResult =
  | { status: "off" | "too-early" | "too-late" | "exists" | "busy" | "gave-up" | "no-stories" }
  | { status: "generated"; dateKey: string; characters: number; estimatedCredits: number }
  | { status: "failed"; dateKey: string; error: string };

const STALE_AFTER_MS = 10 * 60 * 1000;

/**
 * Makes today's shared brief MP3 at most once. It does nothing unless TTS_ENABLED=true, only runs in the
 * morning window, and an existing day (ready, or being made right now) is never regenerated.
 */
export async function ensureBriefAudio(deps: PipelineDeps): Promise<PipelineResult> {
  if (!briefAudioGenerationOn(deps.env)) return { status: "off" };
  const now = deps.now ?? new Date();
  const parts = zonedParts(now, BRIEF_AUDIO_ZONE);
  const minutes = parts.hour * 60 + parts.minute;
  if (!inAudioWindow(minutes)) return { status: minutes < AUDIO_WINDOW_END_MINUTE ? "too-early" : "too-late" };
  const dateKey = localDateKeyInZone(now, BRIEF_AUDIO_ZONE);
  const existing = await deps.store.get(dateKey);
  if (existing?.status === "ready") return { status: "exists" };
  if (existing && existing.attempts >= MAX_AUDIO_ATTEMPTS && existing.status === "failed") return { status: "gave-up" };

  const stories = await deps.loadStories();
  if (stories.length === 0) return { status: "no-stories" };
  const settings = ttsSettings(deps.env);
  const dateLabel = new Intl.DateTimeFormat("en-US", { timeZone: BRIEF_AUDIO_ZONE, weekday: "long", month: "long", day: "numeric" }).format(now);
  const script = buildSharedBriefScript({ dateLabel, stories });
  const claim: BriefAudioRecord = {
    status: "generating",
    attempts: (existing?.attempts ?? 0) + 1,
    startedAt: now.toISOString(),
    model: settings.model,
    voiceId: settings.voiceId,
  };
  const won = await deps.store.claim(dateKey, claim, {
    staleBefore: new Date(now.getTime() - STALE_AFTER_MS).toISOString(),
    maxAttempts: MAX_AUDIO_ATTEMPTS,
  });
  if (!won) return { status: "busy" };
  try {
    const bytes = await deps.synthesize({ text: script, apiKey: settings.apiKey, voiceId: settings.voiceId, model: settings.model });
    const url = await deps.upload(`brief-audio/${dateKey}.mp3`, bytes);
    const estimatedCredits = estimateCredits(script.length, settings.model);
    await deps.store.save(dateKey, { ...claim, status: "ready", url, script, characters: script.length, estimatedCredits });
    return { status: "generated", dateKey, characters: script.length, estimatedCredits };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    await deps.store.save(dateKey, { ...claim, status: "failed", error: message.slice(0, 200) });
    return { status: "failed", dateKey, error: message.slice(0, 200) };
  }
}
