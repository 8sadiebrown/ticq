import "server-only";
import { database } from "./db";

export const DEMO_USER_ID = "user_demo";

/** Escapes LIKE wildcards so a user id only matches its own "<id>:" rows. */
function likePrefix(id: string): string {
  return id.replace(/[\\%_]/g, (ch) => "\\" + ch) + ":%";
}

/**
 * Permanently deletes a user and everything stored for them, in one write transaction (all or nothing).
 * Returns false, and changes nothing, for the shared demo account.
 */
export async function deleteUserAccount(userId: string): Promise<boolean> {
  if (!userId || userId === DEMO_USER_ID) return false;
  const prefix = likePrefix(userId);
  const books = "select id from portfolios where user_id = ?";
  await database().batch(
    [
      { sql: "delete from lots where portfolio_id in (" + books + ")", args: [userId] },
      { sql: "delete from positions where portfolio_id in (" + books + ")", args: [userId] },
      { sql: "delete from trades where portfolio_id in (" + books + ")", args: [userId] },
      { sql: "delete from portfolios where user_id = ?", args: [userId] },
      { sql: "delete from watchlist where user_id = ?", args: [userId] },
      { sql: "delete from alert_rules where user_id = ?", args: [userId] },
      { sql: "delete from notifications where user_id = ?", args: [userId] },
      { sql: "delete from push_subs where user_id = ?", args: [userId] },
      { sql: "delete from ios_push_tokens where user_id = ?", args: [userId] },
      // Clubs this user belongs to; empty clubs (and their join codes) go away, as when leaving a club.
      {
        sql: "delete from clubs where id in (select club_id from club_members where user_id = ?) and not exists (select 1 from club_members m where m.club_id = clubs.id and m.user_id <> ?)",
        args: [userId, userId],
      },
      { sql: "delete from clubs where owner_id = ? and not exists (select 1 from club_members m where m.club_id = clubs.id)", args: [userId] },
      { sql: "delete from club_members where user_id = ?", args: [userId] },
      // Per-user documents: saved briefs, weekly recap, alert story links, "My subscriptions".
      { sql: "delete from documents where kind = 'brief' and id like ? escape '\\'", args: [prefix] },
      { sql: "delete from documents where kind = 'alert_story' and id like ? escape '\\'", args: [prefix] },
      { sql: "delete from documents where kind = 'recap' and id = ?", args: [userId + ":latest"] },
      { sql: "delete from documents where kind = 'subs' and id = ?", args: [userId] },
      { sql: "delete from users where id = ?", args: [userId] },
    ],
    "write",
  );
  return true;
}
