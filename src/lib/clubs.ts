import "server-only";
import { all, get } from "./db";
import { rankMembers, type Standing } from "./engine/clubs";

export type MyClub = { id: string; name: string; code: string; memberCount: number; standings: Standing[] };

/** The signed-in user's club (a user is in at most one), with the practice-portfolio leaderboard. */
export async function loadClub(userId: string, livePrices: Record<string, { price: number }>): Promise<MyClub | null> {
  const club = await get<{ id: string; name: string; code: string }>(
    "select c.id, c.name, c.code from clubs c join club_members m on m.club_id = c.id where m.user_id = ?",
    [userId],
  );
  if (!club) return null;
  const members = await all<{ user_id: string; name: string; start_equity: number; cash: number | null; portfolio_id: string | null }>(
    `select m.user_id, u.name, m.start_equity, p.cash, p.id as portfolio_id
       from club_members m join users u on u.id = m.user_id
       left join portfolios p on p.user_id = m.user_id and p.kind = 'practice'
      where m.club_id = ?`,
    [club.id],
  );
  const held = await all<{ portfolio_id: string; ticker: string; shares: number }>(
    `select pos.portfolio_id, pos.ticker, pos.shares from positions pos
       join portfolios p on p.id = pos.portfolio_id and p.kind = 'practice'
       join club_members m on m.user_id = p.user_id where m.club_id = ?`,
    [club.id],
  );
  const stored = await all<{ ticker: string; price: number }>("select ticker, price from quotes");
  const prices: Record<string, number> = Object.fromEntries(stored.map((row) => [row.ticker, row.price]));
  for (const [ticker, quote] of Object.entries(livePrices)) prices[ticker] = quote.price;
  const standings = rankMembers(
    members.map((member) => {
      const positions = held.filter((row) => row.portfolio_id === member.portfolio_id && row.shares > 0);
      const priced = member.cash !== null && positions.every((row) => prices[row.ticker] !== undefined);
      return {
        userId: member.user_id,
        name: member.name,
        startEquity: member.start_equity,
        equity: priced ? (member.cash as number) + positions.reduce((sum, row) => sum + row.shares * prices[row.ticker], 0) : null,
      };
    }),
  );
  return { id: club.id, name: club.name, code: club.code, memberCount: members.length, standings };
}
