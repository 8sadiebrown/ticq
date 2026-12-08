import { randomUUID } from "node:crypto";
import { currentUser } from "@/lib/auth";
import { run } from "@/lib/db";

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = (await request.json()) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  if (!body.endpoint || !body.keys?.p256dh || !body.keys.auth) {
    return Response.json({ error: "invalid subscription" }, { status: 400 });
  }
  await run(
    "insert into push_subs (id, user_id, endpoint, p256dh, auth) values (?, ?, ?, ?, ?) on conflict(endpoint) do update set user_id = excluded.user_id",
    [randomUUID(), user.id, body.endpoint, body.keys.p256dh, body.keys.auth],
  );
  return Response.json({ ok: true, push: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) });
}
