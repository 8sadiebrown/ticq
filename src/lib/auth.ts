import { cookies } from "next/headers";
import { get } from "./db";
import { bootstrap } from "./seed";
import { cookieOptions, readSession, SESSION_COOKIE, signSession } from "./session";

export { cookieOptions, readSession, SESSION_COOKIE, signSession };

export type UserRecord = {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  timezone: string;
  regions: string;
  sectors: string;
  experience: "new" | "learning" | "professional";
  use_practice: number;
  use_real: number;
  portfolio_view: "practice" | "real" | "combined";
  alert_move: number;
  quiet_start: number;
  quiet_end: number;
  notify_push: number;
  notify_email: number;
  notify_in_app: number;
  onboarding_complete: number;
  theme: string;
  streak: number;
  last_quiz_date: string | null;
  badges: string;
  lessons_done: string;
  target_allocation: string;
  created_at: string;
};

export async function currentUser(): Promise<UserRecord | null> {
  await bootstrap();
  const jar = await cookies();
  const userId = await readSession(jar.get(SESSION_COOKIE)?.value);
  if (!userId) return null;
  const user = await get<UserRecord>("select * from users where id = ?", [userId]);
  return user ?? null;
}

