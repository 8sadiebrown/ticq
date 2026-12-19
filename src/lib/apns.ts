import "server-only";
import http2 from "node:http2";
import { createPrivateKey, sign } from "node:crypto";
import { all, run } from "./db";

type ApnsConfig = { keyId: string; teamId: string; bundleId: string; privateKey: string; host: string };

/** APNs settings from the environment, or null when push for the iPhone app isn't configured (the normal case today). */
export function apnsConfig(env: Record<string, string | undefined> = process.env): ApnsConfig | null {
  const keyId = env.APNS_KEY_ID?.trim();
  const teamId = env.APNS_TEAM_ID?.trim();
  const bundleId = env.APNS_BUNDLE_ID?.trim();
  const privateKey = env.APNS_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  if (!keyId || !teamId || !bundleId || !privateKey) return null;
  const host = env.APNS_ENV === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
  return { keyId, teamId, bundleId, privateKey, host };
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString("base64url");

let cached: { jwt: string; madeAt: number; keyId: string } | null = null;

/** Provider token (ES256 JWT). Apple accepts one for up to 60 minutes; reuse it for 45. */
function providerToken(config: ApnsConfig): string {
  if (cached && cached.keyId === config.keyId && Date.now() - cached.madeAt < 45 * 60_000) return cached.jwt;
  const header = b64url(JSON.stringify({ alg: "ES256", kid: config.keyId }));
  const claims = b64url(JSON.stringify({ iss: config.teamId, iat: Math.floor(Date.now() / 1000) }));
  const signature = sign("sha256", Buffer.from(header + "." + claims), {
    key: createPrivateKey(config.privateKey),
    dsaEncoding: "ieee-p1363",
  });
  const jwt = header + "." + claims + "." + b64url(signature);
  cached = { jwt, madeAt: Date.now(), keyId: config.keyId };
  return jwt;
}

type PushMessage = { title: string; body: string; url: string };

function sendOne(client: http2.ClientHttp2Session, config: ApnsConfig, jwt: string, token: string, message: PushMessage): Promise<number> {
  return new Promise((resolve) => {
    const payload = JSON.stringify({ aps: { alert: { title: message.title, body: message.body }, sound: "default" }, url: message.url });
    const req = client.request({
      ":method": "POST",
      ":path": "/3/device/" + token,
      authorization: "bearer " + jwt,
      "apns-topic": config.bundleId,
      "apns-push-type": "alert",
      "apns-priority": "10",
      "content-type": "application/json",
    });
    let status = 0;
    req.on("response", (headers) => { status = Number(headers[":status"] ?? 0); });
    req.on("data", () => undefined);
    req.on("end", () => resolve(status));
    req.on("error", () => resolve(0));
    req.setTimeout(8_000, () => { req.close(); resolve(0); });
    req.end(payload);
  });
}

export type ApnsTickResult = { enabled: boolean; sent: number; failed: number; removed: number };

/**
 * Sends an iPhone push to each listed user who has the app installed. Does nothing unless the APNs
 * environment variables are set. Never throws.
 */
export async function sendIosPush(userIds: string[], message: PushMessage): Promise<ApnsTickResult> {
  const result: ApnsTickResult = { enabled: false, sent: 0, failed: 0, removed: 0 };
  const config = apnsConfig();
  if (!config || !userIds.length) return result;
  result.enabled = true;
  let client: http2.ClientHttp2Session | null = null;
  try {
    const placeholders = userIds.map(() => "?").join(",");
    const rows = await all<{ token: string }>(
      "select t.token from ios_push_tokens t join users u on u.id = t.user_id where t.user_id in (" + placeholders + ") and u.notify_push = 1",
      userIds,
    );
    if (!rows.length) return result;
    const jwt = providerToken(config);
    client = http2.connect("https://" + config.host);
    client.on("error", () => undefined);
    for (const row of rows) {
      const status = await sendOne(client, config, jwt, row.token, message);
      if (status === 200) result.sent++;
      else if (status === 410) {
        await run("delete from ios_push_tokens where token = ?", [row.token]).catch(() => undefined);
        result.removed++;
      } else result.failed++;
    }
  } catch (error) {
    console.error("apns push failed", error instanceof Error ? error.message : "error");
  } finally {
    client?.close();
  }
  return result;
}
