/**
 * Pure helpers for the shared daily brief audio: the script that gets read aloud, the day key, the
 * credit math, and the on/off switch. Nothing in here touches the network, so it is easy to test.
 */

export type AudioStory = { headline: string; takeaway: string; meansForYou?: string; live?: boolean };

export const MAX_SCRIPT_CHARACTERS = 2800;

/** One script for everybody. It never mentions a name, a holding, or a portfolio. */
export function buildSharedBriefScript(input: { dateLabel: string; stories: AudioStory[]; maxStories?: number }): string {
  let count = Math.min(input.stories.length, input.maxStories ?? 6);
  const script = renderScript(input.dateLabel, input.stories.slice(0, count));
  // A hard ceiling keeps one unusually wordy news day from costing double.
  if (script.length <= MAX_SCRIPT_CHARACTERS) return script;
  while (count > 1) {
    count -= 1;
    const shorter = renderScript(input.dateLabel, input.stories.slice(0, count));
    if (shorter.length <= MAX_SCRIPT_CHARACTERS) return shorter;
  }
  return renderScript(input.dateLabel, input.stories.slice(0, 1));
}

function renderScript(dateLabel: string, stories: AudioStory[]): string {
  const clean = (text: string) => text.replace(/\s+/g, " ").trim();
  const sentence = (text: string) => {
    const value = clean(text);
    return /[.!?]$/.test(value) ? value : `${value}.`;
  };
  const parts = [`Good morning. This is your Ticq 7am Brief for ${dateLabel}.`];
  stories.forEach((story, index) => {
    const lead = index === 0 ? "First up." : index === stories.length - 1 && stories.length > 2 ? "And last." : "Next.";
    // Live headlines carry a stock line instead of a real "what it means"; reading it aloud sounds like filler.
    const means = story.meansForYou && !story.live ? ` ${sentence(story.meansForYou)}` : "";
    const takeaway = story.takeaway.trim() ? ` ${sentence(story.takeaway)}` : "";
    parts.push(`${lead} ${sentence(story.headline)}${takeaway}${means}`);
  });
  parts.push("That is your 7am Brief. Ticq is educational. It is not investment advice, and nothing here is a guarantee.");
  return parts.join(" ");
}

/** The brief is shared, so it is keyed by the New York calendar date it is meant for. */
export const BRIEF_AUDIO_ZONE = "America/New_York";

/** Documented ElevenAPI credit rates per character: v4, v3 and Multilingual v2 cost 1; Flash/Turbo models cost 0.5. */
export function creditsPerCharacter(model: string): number {
  return /flash|turbo|conversational/i.test(model) ? 0.5 : 1;
}

export function estimateCredits(characters: number, model: string): number {
  return Math.ceil(characters * creditsPerCharacter(model));
}

export type Env = Record<string, string | undefined>;

export const DEFAULT_ELEVENLABS_VOICE = "EXAVITQu4vr4xnSDxMaL";
export const DEFAULT_ELEVENLABS_MODEL = "eleven_v4";

export function ttsSettings(env: Env) {
  return {
    apiKey: env.ELEVENLABS_API_KEY ?? "",
    voiceId: env.ELEVENLABS_VOICE_ID || DEFAULT_ELEVENLABS_VOICE,
    model: env.ELEVENLABS_MODEL || DEFAULT_ELEVENLABS_MODEL,
  };
}

/** Generation spends credits, so it needs the flag, the key and a place to store the file. */
export function briefAudioGenerationOn(env: Env): boolean {
  return env.TTS_ENABLED === "true" && Boolean(env.ELEVENLABS_API_KEY) && Boolean(env.BLOB_READ_WRITE_TOKEN);
}

/** Minutes after local midnight when the cron tick may start making today's audio (6:30am). */
export const AUDIO_WINDOW_START_MINUTE = 6 * 60 + 30;
/** The tick keeps retrying until 11am so one missed tick does not cost a day. */
export const AUDIO_WINDOW_END_MINUTE = 11 * 60;
export const MAX_AUDIO_ATTEMPTS = 3;

export function inAudioWindow(minutesSinceMidnight: number): boolean {
  return minutesSinceMidnight >= AUDIO_WINDOW_START_MINUTE && minutesSinceMidnight < AUDIO_WINDOW_END_MINUTE;
}

/** Splits long text at sentence ends so each ElevenLabs request stays under the model's limit. */
export function chunkText(text: string, limit = 9000): string[] {
  const sentences = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [text];
  const chunks: string[] = [];
  let current = "";
  for (const raw of sentences) {
    let sentence = raw;
    while (sentence.length > limit) {
      const cut = sentence.lastIndexOf(" ", limit);
      const at = cut > 0 ? cut : limit;
      if (current) chunks.push(current.trim());
      current = "";
      chunks.push(sentence.slice(0, at).trim());
      sentence = sentence.slice(at);
    }
    if ((current + sentence).length > limit && current) {
      chunks.push(current.trim());
      current = "";
    }
    current += sentence;
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

export type ScriptSection = { lead?: string; headline?: string; body: string };

/**
 * Splits a stored shared script back into readable parts: the opening line, one part per story (lead,
 * headline, summary), and the closing line. Falls back to one part if the script has an unknown shape.
 */
export function parseSharedBriefScript(script: string): { intro: string; stories: ScriptSection[]; outro: string } {
  const text = script.replace(/\s+/g, " ").trim();
  const outroMatch = /That is your 7am Brief\..*$/.exec(text);
  const outro = outroMatch ? outroMatch[0] : "";
  const core = outroMatch ? text.slice(0, outroMatch.index).trim() : text;
  const leadRe = /(?:^|\s)(First up\.|Next\.|And last\.)\s/g;
  const marks: { index: number; lead: string; end: number }[] = [];
  for (const match of core.matchAll(leadRe)) {
    const lead = match[1];
    const index = match.index + match[0].indexOf(lead);
    marks.push({ index, lead, end: match.index + match[0].length });
  }
  if (!marks.length) return { intro: core, stories: [], outro };
  const intro = core.slice(0, marks[0].index).trim();
  const stories = marks.map((mark, i) => {
    const chunk = core.slice(mark.end, i + 1 < marks.length ? marks[i + 1].index : core.length).trim();
    const split = /^(.+?[.!?])\s+([\s\S]*)$/.exec(chunk);
    return split ? { lead: mark.lead, headline: split[1], body: split[2] } : { lead: mark.lead, headline: chunk, body: "" };
  });
  return { intro, stories, outro };
}
