import { currentUser } from "@/lib/auth";
import { run } from "@/lib/db";

/** Saves the APNs device token of the signed-in reader using the native iPhone app. */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { token?: unknown };
  const token = typeof body.token === "string" ? body.token.trim().toLowerCase() : "";
  if (!/^[0-9a-f]{32,200}$/.test(token)) return Response.json({ error: "invalid token" }, { status: 400 });
  const now = new Date().toISOString();
  await run(
    "insert into ios_push_tokens (token, user_id, created_at, updated_at) values (?, ?, ?, ?) on conflict(token) do update set user_id = excluded.user_id, updated_at = excluded.updated_at",
    [token, user.id, now, now],
  );
  return Response.json({ ok: true });
}

/** Removes a device token, for example when the reader signs out of the app. */
export async function DELETE(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { token?: unknown };
  const token = typeof body.token === "string" ? body.token.trim().toLowerCase() : "";
  if (!token) return Response.json({ error: "invalid token" }, { status: 400 });
  await run("delete from ios_push_tokens where token = ? and user_id = ?", [token, user.id]);
  return Response.json({ ok: true });
}
