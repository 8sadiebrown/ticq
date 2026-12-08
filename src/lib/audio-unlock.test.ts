import { afterEach, describe, expect, it } from "vitest";
import { enablePlaybackAudioSession, isIosDevice, startSilentKeeper, stopSilentKeeper } from "./audio-unlock";

const g = globalThis as Record<string, unknown>;
const saved = { navigator: g.navigator, document: g.document };
afterEach(() => {
  Object.defineProperty(globalThis, "navigator", { value: saved.navigator, configurable: true });
  stopSilentKeeper();
});
function setNav(value: unknown) {
  Object.defineProperty(globalThis, "navigator", { value, configurable: true });
}

describe("enablePlaybackAudioSession", () => {
  it("does nothing where the Audio Session API is missing (Chrome, Android, older Safari)", () => {
    setNav({ userAgent: "Mozilla/5.0 (Windows NT 10.0)" });
    expect(enablePlaybackAudioSession()).toBe(false);
    expect(() => startSilentKeeper()).not.toThrow();
  });
  it("sets type to playback when supported", () => {
    const session = { type: "auto" };
    setNav({ userAgent: "iPhone", audioSession: session });
    expect(enablePlaybackAudioSession()).toBe(true);
    expect(session.type).toBe("playback");
  });
  it("survives a browser that rejects the assignment", () => {
    const session = {
      get type() { return "auto"; },
      set type(_v: string) { throw new Error("nope"); },
    };
    setNav({ userAgent: "iPhone", audioSession: session });
    expect(enablePlaybackAudioSession()).toBe(false);
  });
});

describe("isIosDevice", () => {
  it("detects iPhone and iPadOS-as-Mac, not desktop or Android", () => {
    setNav({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)", platform: "iPhone", maxTouchPoints: 5 });
    expect(isIosDevice()).toBe(true);
    setNav({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 5 });
    expect(isIosDevice()).toBe(true);
    setNav({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 0 });
    expect(isIosDevice()).toBe(false);
    setNav({ userAgent: "Mozilla/5.0 (Linux; Android 14)", platform: "Linux armv8l", maxTouchPoints: 5 });
    expect(isIosDevice()).toBe(false);
  });
});
