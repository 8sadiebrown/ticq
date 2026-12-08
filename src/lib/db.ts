import fs from "node:fs";
import path from "node:path";
import { createClient, type Client, type InValue } from "@libsql/client";

let client: Client | null = null;

export function database(): Client {
  if (client) return client;
  const configured = process.env.DATABASE_URL;
  if (configured && !configured.startsWith("file:")) {
    client = createClient({ url: configured, authToken: process.env.DATABASE_AUTH_TOKEN });
    return client;
  }
  const file = configured?.startsWith("file:")
    ? configured.slice("file:".length)
    : path.join(process.cwd(), "data", "ticq.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  client = createClient({ url: `file:${file}` });
  return client;
}

export async function exec(sql: string): Promise<void> {
  await database().execute(sql);
}

export async function all<T>(sql: string, args: InValue[] = []): Promise<T[]> {
  const result = await database().execute({ sql, args });
  return result.rows as unknown as T[];
}

export async function get<T>(sql: string, args: InValue[] = []): Promise<T | undefined> {
  const rows = await all<T>(sql, args);
  return rows[0];
}

export async function run(sql: string, args: InValue[] = []): Promise<void> {
  await database().execute({ sql, args });
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  timezone TEXT NOT NULL,
  regions TEXT NOT NULL,
  sectors TEXT NOT NULL,
  experience TEXT NOT NULL,
  use_practice INTEGER NOT NULL,
  use_real INTEGER NOT NULL,
  portfolio_view TEXT NOT NULL,
  alert_move REAL NOT NULL,
  quiet_start INTEGER NOT NULL,
  quiet_end INTEGER NOT NULL,
  notify_push INTEGER NOT NULL,
  notify_email INTEGER NOT NULL,
  notify_in_app INTEGER NOT NULL,
  onboarding_complete INTEGER NOT NULL,
  theme TEXT NOT NULL,
  streak INTEGER NOT NULL,
  last_quiz_date TEXT,
  badges TEXT NOT NULL,
  lessons_done TEXT NOT NULL,
  target_allocation TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS portfolios (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  cash REAL NOT NULL,
  UNIQUE(user_id, kind)
);
CREATE TABLE IF NOT EXISTS positions (
  id TEXT PRIMARY KEY,
  portfolio_id TEXT NOT NULL,
  ticker TEXT NOT NULL,
  shares REAL NOT NULL,
  avg_cost REAL NOT NULL,
  opened_at TEXT,
  UNIQUE(portfolio_id, ticker)
);
CREATE TABLE IF NOT EXISTS trades (
  id TEXT PRIMARY KEY,
  portfolio_id TEXT NOT NULL,
  ticker TEXT NOT NULL,
  side TEXT NOT NULL,
  shares REAL NOT NULL,
  price REAL NOT NULL,
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS watchlist (
  user_id TEXT NOT NULL,
  ticker TEXT NOT NULL,
  PRIMARY KEY (user_id, ticker)
);
CREATE TABLE IF NOT EXISTS documents (
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (kind, id)
);
CREATE TABLE IF NOT EXISTS quotes (
  ticker TEXT PRIMARY KEY,
  price REAL NOT NULL,
  prev_close REAL NOT NULL,
  volume REAL NOT NULL,
  avg_volume REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS alert_rules (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  ticker TEXT NOT NULL,
  kind TEXT NOT NULL,
  threshold REAL,
  forms TEXT,
  enabled INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  ticker TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  read INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  endpoint TEXT UNIQUE NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

let migrated = false;

export async function migrate(): Promise<void> {
  if (migrated) return;
  await database().executeMultiple(SCHEMA);
  migrated = true;
}
