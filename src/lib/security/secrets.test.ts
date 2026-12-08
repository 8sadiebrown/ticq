import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(process.cwd(), "src");
const SECRET_ENV = [
  "FINNHUB_API_KEY",
  "NEWSAPI_KEY",
  "POLYGON_API_KEY",
  "ALPHAVANTAGE_API_KEY",
  "LLM_API_KEY",
  "OPENAI_API_KEY",
  "TTS_API_KEY",
  "ELEVENLABS_API_KEY",
  "RESEND_API_KEY",
  "CRON_SECRET",
  "AUTH_SECRET",
  "DATABASE_AUTH_TOKEN",
  "VAPID_PRIVATE_KEY",
  "SNAPTRADE_CONSUMER_KEY",
  "PLAID_SECRET",
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function resolveImport(from: string, spec: string): string | null {
  let base: string | null = null;
  if (spec.startsWith("@/")) base = path.join(root, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  if (!base) return null;
  const candidates = [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

describe("server secrets stay off the client", () => {
  const files = walk(root);

  it("does not prefix secret env vars with NEXT_PUBLIC_", () => {
    const leaked: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      const names = text.match(/NEXT_PUBLIC_[A-Z0-9_]+/g) ?? [];
      for (const name of names) {
        if (name === "NEXT_PUBLIC_VAPID_PUBLIC_KEY") continue;
        if (/KEY|SECRET|TOKEN/.test(name)) leaked.push(`${path.relative(root, file)}:${name}`);
      }
    }
    expect(leaked).toEqual([]);
  });

  it("does not let a client module read a secret or import the Finnhub client", () => {
    const clientRoots = files.filter((file) => {
      const text = fs.readFileSync(file, "utf8");
      return text.includes('"use client"') || text.includes("'use client'");
    });
    const seen = new Set<string>();
    const queue = [...clientRoots];
    const problems: string[] = [];
    while (queue.length) {
      const file = queue.pop();
      if (!file || seen.has(file)) continue;
      seen.add(file);
      const text = fs.readFileSync(file, "utf8");
      const serverModule = (text.includes('"use server"') || text.includes("'use server'")) && !text.includes("use client");
      if (serverModule) continue;
      for (const name of SECRET_ENV) {
        if (text.includes(`process.env.${name}`)) problems.push(`${path.relative(root, file)} reads ${name}`);
      }
      const specs = [...text.matchAll(/from\s+["']([^"']+)["']/g)].map((match) => match[1]);
      for (const spec of specs) {
        if (spec.includes("finnhub")) problems.push(`${path.relative(root, file)} imports ${spec}`);
        const next = resolveImport(file, spec);
        if (next) queue.push(next);
      }
    }
    expect(problems).toEqual([]);
  });

  it("does not return secret env values from API routes", () => {
    const routes = files.filter((file) => file.includes(`${path.sep}app${path.sep}api${path.sep}`));
    const problems: string[] = [];
    for (const file of routes) {
      const text = fs.readFileSync(file, "utf8").replace(/Boolean\(\s*process\.env\.[A-Z0-9_]+[^)]*\)/g, "Boolean(redacted)");
      for (const name of SECRET_ENV) {
        if (new RegExp(`json\\([^)]*process\\.env\\.${name}\\b`).test(text)) {
          problems.push(`${path.relative(root, file)} returns ${name}`);
        }
      }
    }
    expect(problems).toEqual([]);
    expect(routes.length).toBeGreaterThan(0);
  });
});
