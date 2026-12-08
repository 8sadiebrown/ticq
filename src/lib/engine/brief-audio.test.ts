import { describe, expect, it } from "vitest";
import {
  briefAudioGenerationOn,
  buildSharedBriefScript,
  chunkText,
  creditsPerCharacter,
  estimateCredits,
  inAudioWindow,
  MAX_SCRIPT_CHARACTERS,
  ttsSettings,
} from "./brief-audio";
import { STORIES } from "./test-fixtures";

describe("buildSharedBriefScript", () => {
  const script = buildSharedBriefScript({ dateLabel: "Tuesday, December 8", stories: STORIES });

  it("is one script for everybody: no name, no portfolio", () => {
    expect(script.startsWith("Good morning. This is your Ticq 7am Brief for Tuesday, December 8.")).toBe(true);
    expect(script).not.toMatch(/portfolio|your holdings|practice/i);
    expect(script).toMatch(/not investment advice/);
  });
  it("reads the top stories with a plain-English what-it-means line", () => {
    expect(script).toContain(STORIES[0].headline);
    expect(script).toContain(STORIES[0].meansForYou);
    expect(script.match(/First up\.|Next\.|And last\./g)?.length).toBe(6);
  });
  it("skips the stock explainer on live headlines", () => {
    const live = buildSharedBriefScript({
      dateLabel: "Monday",
      stories: [{ headline: "Live headline", takeaway: "Short take", meansForYou: "This headline is live from Finnhub.", live: true }],
    });
    expect(live).not.toContain("live from Finnhub");
  });
  it("stays under the character ceiling even on a wordy day", () => {
    const wordy = Array.from({ length: 6 }, (_, i) => ({ headline: `Headline ${i}`, takeaway: "word ".repeat(150), meansForYou: "more ".repeat(100) }));
    expect(buildSharedBriefScript({ dateLabel: "Monday", stories: wordy }).length).toBeLessThanOrEqual(MAX_SCRIPT_CHARACTERS);
  });
});

describe("credits", () => {
  it("uses the documented per-character rates", () => {
    expect(creditsPerCharacter("eleven_v4")).toBe(1);
    expect(creditsPerCharacter("eleven_v3")).toBe(1);
    expect(creditsPerCharacter("eleven_multilingual_v2")).toBe(1);
    expect(creditsPerCharacter("eleven_flash_v2_5")).toBe(0.5);
    expect(creditsPerCharacter("eleven_v4_turbo")).toBe(0.5);
    expect(estimateCredits(1800, "eleven_flash_v2_5")).toBe(900);
  });
});

describe("generation switch", () => {
  const on = { TTS_ENABLED: "true", ELEVENLABS_API_KEY: "k", BLOB_READ_WRITE_TOKEN: "b" };
  it("is off unless the flag, the key and the storage are all present", () => {
    expect(briefAudioGenerationOn({})).toBe(false);
    expect(briefAudioGenerationOn({ ...on, TTS_ENABLED: undefined })).toBe(false);
    expect(briefAudioGenerationOn({ ...on, TTS_ENABLED: "1" })).toBe(false);
    expect(briefAudioGenerationOn({ ...on, ELEVENLABS_API_KEY: "" })).toBe(false);
    expect(briefAudioGenerationOn({ ...on, BLOB_READ_WRITE_TOKEN: undefined })).toBe(false);
    expect(briefAudioGenerationOn(on)).toBe(true);
  });
  it("reads voice and model from env with safe defaults", () => {
    expect(ttsSettings({}).model).toBe("eleven_v4");
    expect(ttsSettings({ ELEVENLABS_VOICE_ID: "abc", ELEVENLABS_MODEL: "eleven_flash_v2_5" })).toMatchObject({ voiceId: "abc", model: "eleven_flash_v2_5" });
  });
});

describe("morning window", () => {
  it("opens at 6:30am and closes at 11am", () => {
    expect(inAudioWindow(6 * 60 + 29)).toBe(false);
    expect(inAudioWindow(6 * 60 + 30)).toBe(true);
    expect(inAudioWindow(10 * 60 + 59)).toBe(true);
    expect(inAudioWindow(11 * 60)).toBe(false);
  });
});

describe("chunkText", () => {
  it("keeps short text whole", () => {
    expect(chunkText("One. Two.")).toEqual(["One. Two."]);
  });
  it("splits at sentence ends under the limit and loses nothing", () => {
    const text = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} is here.`).join(" ");
    const chunks = chunkText(text, 200);
    expect(chunks.every((c) => c.length <= 200)).toBe(true);
    expect(chunks.join(" ").replace(/\s+/g, " ")).toBe(text);
  });
});
