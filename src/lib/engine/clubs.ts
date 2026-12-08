/** Join codes skip look-alike characters (0/O, 1/I/L) so they are easy to read aloud. */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;

export function makeCode(randomInt: (max: number) => number): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i += 1) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

export function normalizeCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function cleanClubName(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 40);
}

export type ClubMember = { userId: string; name: string; startEquity: number; equity: number | null };
export type Standing = { userId: string; name: string; returnPct: number | null; rank: number | null };

/**
 * Practice portfolios only. Return is current practice equity against the equity the member started with when they
 * joined. A member whose holdings cannot all be priced right now is listed unranked at the bottom.
 */
export function rankMembers(members: ClubMember[]): Standing[] {
  const scored = members.map((member) => ({
    userId: member.userId,
    name: member.name,
    returnPct: member.equity !== null && member.startEquity > 0 ? member.equity / member.startEquity - 1 : null,
  }));
  const ranked = scored.filter((row) => row.returnPct !== null).sort((a, b) => (b.returnPct as number) - (a.returnPct as number) || a.name.localeCompare(b.name));
  const unranked = scored.filter((row) => row.returnPct === null).sort((a, b) => a.name.localeCompare(b.name));
  return [...ranked.map((row, index) => ({ ...row, rank: index + 1 })), ...unranked.map((row) => ({ ...row, rank: null }))];
}
