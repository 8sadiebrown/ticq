import { chunkText } from "../engine/brief-audio";

export class TtsError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "TtsError";
  }
}

export type SynthesizeInput = {
  text: string;
  apiKey: string;
  voiceId: string;
  model: string;
  fetchImpl?: typeof fetch;
};

/**
 * Text to MP3 through ElevenLabs. Long text is split at sentence ends and the MP3 pieces are joined;
 * MP3 frames can be concatenated without re-encoding. Throws TtsError on any non-200 so the caller
 * never stores a half-made file. The API key only ever travels in the request header.
 */
export async function synthesizeSpeech(input: SynthesizeInput): Promise<Buffer> {
  const doFetch = input.fetchImpl ?? fetch;
  const pieces: Buffer[] = [];
  const chunks = chunkText(input.text);
  for (let index = 0; index < chunks.length; index += 1) {
    const response = await doFetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(input.voiceId)}?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: { "xi-api-key": input.apiKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
        body: JSON.stringify({
          text: chunks[index],
          model_id: input.model,
          // Gives the second and later pieces the same pacing as the first.
          previous_text: index > 0 ? chunks[index - 1].slice(-300) : undefined,
        }),
      },
    );
    if (!response.ok) {
      let detail = "";
      try {
        const body = (await response.json()) as { detail?: { status?: string; message?: string } | string };
        detail = typeof body.detail === "string" ? body.detail : (body.detail?.status ?? "");
      } catch {
        /* body was not JSON */
      }
      throw new TtsError(`ElevenLabs returned ${response.status}${detail ? ` (${detail})` : ""}`, response.status);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 1000) throw new TtsError("ElevenLabs returned an empty audio file", 502);
    pieces.push(bytes);
  }
  return Buffer.concat(pieces);
}
