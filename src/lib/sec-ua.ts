/**
 * SEC's documented format: an app or company name, then a contact email ("Sample Company Name AdminContact@<domain>").
 * The contact email comes from the SEC_CONTACT_EMAIL env var so it is not committed to the public repository.
 * With no contact email set, Ticq makes no SEC requests at all rather than sending an undeclared tool.
 */
export function secUserAgent(env: Record<string, string | undefined> = process.env): string | null {
  const email = (env.SEC_CONTACT_EMAIL ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return `Ticq ${email}`;
}
