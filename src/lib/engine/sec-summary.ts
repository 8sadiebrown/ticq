import { SECTION_TITLE, type SectionId } from "./sec";

/**
 * Picks what a model should read from a long filing section, and checks what it writes back. Pure, so it is
 * tested without the network: the section sampler (which parts of Item 1, 1A and 7 are worth the token budget),
 * the per-section prompts, and the bullet quality filters (fragments, boilerplate, duplicates, ungrounded numbers).
 */

export const SUMMARY_VERSION = 5;

// ---------------------------------------------------------------------------------------------------------------
// Sampling

const NOISE_LINE = /^(?:table of contents|\d{1,3}|page \d+|part [ivx]+|\(?continued\)?|.{3,60}\|\s*\d{4} form 10-[kq]\s*\|\s*\d+)$/i;
const FORWARD_LOOKING = /forward-looking|private securities litigation reform act|safe harbor/i;

type Block = { heading: string; lines: string[]; index: number };

function numericTokens(line: string): number {
  return (line.match(/[$(]?-?\d[\d,.]*%?\)?/g) ?? []).length;
}

/** A short title-like line that is not a table row: "Results of Operations", "Net Sales", "AWS". */
function isHeading(line: string): boolean {
  if (line.length < 2 || line.length > 90) return false;
  if (/[.,;:]$/.test(line) || NOISE_LINE.test(line)) return false;
  if (!/^[A-Z“"‘']/.test(line)) return false;
  if (line.includes("$") || numericTokens(line) > 1) return false;
  if (line.split(/\s+/).length > 12) return false;
  return /[A-Za-z]{3}/.test(line);
}

function splitBlocks(text: string): Block[] {
  const blocks: Block[] = [{ heading: "", lines: [], index: 0 }];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || NOISE_LINE.test(line)) continue;
    if (isHeading(line)) blocks.push({ heading: line, lines: [], index: blocks.length });
    else blocks[blocks.length - 1].lines.push(line);
  }
  return blocks.filter((block) => block.lines.length > 0);
}

type Weight = { score: number; cap: number };

const MDNA_HIGH = /overview|highlights|results of operations|net (?:sales|revenues?)|revenues?|segment|operating (?:income|results|performance)|gross (?:margin|profit)|net income|guidance|outlook|trends|product|services?|^fiscal|quarter|months ended|north america|international|americas|europe|greater china|aws|cloud/i;
const MDNA_LOW = /forward-looking|cautionary|critical accounting|accounting (?:estimates|policies|pronouncements|standards)|recent accounting|market risk|effect of foreign|exchange rate|non-gaap|contractual|off-balance|commitments|interest (?:income|expense|and)|other (?:income|expense)|equity-method|share-based|income taxes?$|legal proceedings|inventor(?:y|ies)$|goodwill|leases|stock-based/i;
const MDNA_LIQUIDITY = /liquidity|capital (?:resources|return)|cash flows?|dividends?|repurchase|free cash flow/i;

function mdnaWeight(heading: string): Weight {
  if (!heading) return { score: 30, cap: 1800 };
  if (MDNA_LOW.test(heading)) return { score: 8, cap: 700 };
  if (MDNA_HIGH.test(heading)) return { score: 100, cap: 5200 };
  if (MDNA_LIQUIDITY.test(heading)) return { score: 45, cap: 2000 };
  if (/operating expenses|cost of sales|fulfillment|technology|marketing|general and administrative|research and development/i.test(heading)) return { score: 55, cap: 1500 };
  return { score: 50, cap: 1800 };
}

const BIZ_HIGH = /overview|general|business|company background|products?|services?|segments?|customers?|strategy|operations|retail|stores|sellers|developers|platform|how we|revenue|markets?|solutions/i;
const BIZ_LOW = /government|regulat|intellectual property|patents?|trademarks?|human capital|employees|available information|executive officers|sustainab|environment|insurance|legal proceedings|forward-looking|seasonality|backlog|properties/i;

function businessWeight(heading: string): Weight {
  if (!heading) return { score: 70, cap: 3000 };
  if (BIZ_LOW.test(heading)) return { score: 15, cap: 900 };
  if (BIZ_HIGH.test(heading)) return { score: 100, cap: 4200 };
  if (/competition|competitive/i.test(heading)) return { score: 45, cap: 1400 };
  return { score: 55, cap: 2200 };
}

/** Takes blocks by priority until the budget is spent, then returns them in their original order. */
function packBlocks(blocks: Block[], weigh: (heading: string) => Weight, budget: number): string {
  const ranked = blocks.map((block) => ({ block, ...weigh(block.heading) })).sort((a, b) => b.score - a.score || a.block.index - b.block.index);
  const chosen = new Map<number, string>();
  let used = 0;
  for (const { block, cap } of ranked) {
    const body = block.lines.join("\n");
    const cut = body.length > cap ? `${body.slice(0, cap).replace(/\s+\S*$/, "")} …` : body;
    const piece = block.heading ? `${block.heading}\n${cut}` : cut;
    if (used + piece.length > budget) {
      const room = budget - used;
      if (room > 500 && !chosen.has(block.index)) {
        chosen.set(block.index, `${piece.slice(0, room).replace(/\s+\S*$/, "")} …`);
        used = budget;
      }
      continue;
    }
    chosen.set(block.index, piece);
    used += piece.length;
  }
  return [...chosen.entries()].sort((a, b) => a[0] - b[0]).map(([, piece]) => piece).join("\n\n");
}

const GENERIC_RISK = /economic conditions|geopolitical|terroris|natural disaster|catastroph|public health|pandemic|stock price|volatil|anti-?takeover|litigation|legal proceedings|climate|tax(?:es| laws| rates)|interest rates|inflation|accounting standards|exchange rates|currency|internal control|insurance/i;

type Risk = { heading: string; body: string[]; index: number };

/** Each risk factor is a title line followed by a long paragraph. Group labels ("Risks Related to…") are skipped. */
export function parseRisks(text: string): Risk[] {
  const lines = text.split("\n").map((line) => line.trim()).filter((line) => line && !NOISE_LINE.test(line));
  const isTitle = (i: number) => lines[i] !== undefined && /^[A-Z“"]/.test(lines[i]) && !/^[•·▪◦\-–*]/.test(lines[i]) && !/[;,]$/.test(lines[i]) && lines[i].length >= 15 && lines[i].length <= 330 && (lines[i + 1]?.length ?? 0) >= 150;
  const risks: Risk[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!isTitle(i)) continue;
    if (isTitle(i + 1) && lines[i + 1].length <= 330) continue; // the next line is the real title; this one is a group label
    const body: string[] = [];
    let j = i + 1;
    while (j < lines.length && !isTitle(j) && body.join(" ").length < 1600) body.push(lines[j++]);
    risks.push({ heading: lines[i], body, index: risks.length });
    i = j - 1;
  }
  return risks;
}

function sampleRisks(text: string, budget: number): string {
  const risks = parseRisks(text);
  if (risks.length < 3) {
    // No recognisable titles: sample evenly through the section instead of reading only its start.
    return sampleEvenly(text, budget);
  }
  const perBody = Math.max(220, Math.min(520, Math.floor(budget / risks.length) - 160));
  const render = (risk: Risk) => `RISK: ${risk.heading}\n${risk.body.join(" ").slice(0, perBody).replace(/\s+\S*$/, "")}`;
  const ordered = [...risks].sort((a, b) => Number(GENERIC_RISK.test(a.heading)) - Number(GENERIC_RISK.test(b.heading)) || a.index - b.index);
  const chosen = new Set<number>();
  let used = 0;
  for (const risk of ordered) {
    const piece = render(risk).length + 2;
    if (used + piece > budget) continue;
    chosen.add(risk.index);
    used += piece;
  }
  return risks.filter((risk) => chosen.has(risk.index)).map(render).join("\n\n");
}

function sampleEvenly(text: string, budget: number): string {
  if (text.length <= budget) return text;
  const slices = 6;
  const each = Math.floor(budget / slices);
  const step = Math.floor((text.length - each) / (slices - 1));
  return Array.from({ length: slices }, (_, i) => text.slice(i * step, i * step + each)).join("\n…\n");
}

const BUDGET: Record<SectionId, number> = { business: 15_000, risks: 22_000, mdna: 20_000 };

/** The part of a section worth sending to the model, within a character budget. */
export function sampleSection(id: SectionId, text: string): string {
  const cleaned = text
    .split("\n")
    .filter((line) => !NOISE_LINE.test(line.trim()))
    .join("\n");
  if (id === "risks") return sampleRisks(cleaned, BUDGET.risks);
  const blocks = splitBlocks(cleaned)
    .map((block) => ({ ...block, lines: block.lines.filter((line) => !FORWARD_LOOKING.test(line) || line.length < 120) }))
    .filter((block) => block.lines.length > 0);
  if (!blocks.length) return sampleEvenly(cleaned, BUDGET[id]);
  return packBlocks(blocks, id === "mdna" ? mdnaWeight : businessWeight, BUDGET[id]);
}

// ---------------------------------------------------------------------------------------------------------------
// Prompts



export const SECTION_BRIEF: Record<SectionId, string> = {
  business:
    "Write 4 or 5 bullets, in this order: (1) what the company sells, naming its main products or services; (2) its reporting segments or business lines, using the company's own names for them; (3) how it makes money, meaning who pays and for what (for example product sales, subscriptions, advertising, fees, cloud usage), if the text says; (4) one specific fact about its customers, scale, or strategy that sets it apart.",
  risks:
    "Write 3 to 5 bullets. Each names ONE risk that is specific to this company's own business model, products, suppliers, customers, or regulation, and then says in plain English what could happen to the company because of it. Skip generic risks that every company has (the general economy, geopolitics, natural disasters, lawsuits in general, stock price swings, taxes, currency) unless the text gives them a concrete, company-specific twist. Each bullet must be 14 to 35 words so it has room for both the risk and why it matters.",
  mdna:
    "Write 4 to 6 bullets, in this order: (1) revenue trend with the dollar figures and percent change for the latest period versus the prior period; (2) profit trend (operating income, net income or margin) with figures; (3) and (4) segment highlights, naming each reporting segment with its figures; (5) what the company says drove the changes; (6) the outlook or guidance if the text gives any. Never describe accounting policies, estimates, or cash-flow line items unless nothing else is available.",
};

export const SYSTEM_PROMPT = [
  "You explain sections of a company's SEC filing to a beginner investor, in plain English, so they learn something specific about THIS company.",
  "Use ONLY facts stated in the section's text. Do not add numbers, names, dates, causes or forecasts that are not in the text.",
  "Keep figures exactly as written in the text, as numerals with their $ or % signs, and always name the period they cover.",
  "Every bullet is one complete, grammatical sentence of at most 35 words that starts with a capital letter and ends with a period. No fragments, no lists inside a bullet, no jargon without a short explanation.",
  "Name the company or its products and segments directly. Do not write vague sentences that could describe any company.",
  "No advice, no opinions, no predictions of your own, never say whether to buy, sell or hold. No first person. Do not mention item numbers.",
  "For each section also write 'means': one sentence of at most 30 words, with no numerals, saying what a beginner can learn or what to look for in the company's reports because of what this section shows. Educational only, not advice.",
  "Return JSON only.",
].join(" ");

export function buildPrompt(args: { company: string; form: string; filed: string; sections: { id: SectionId; text: string }[]; feedback?: Partial<Record<SectionId, string>> }): string {
  const parts = args.sections.map(({ id, text }) => {
    const feedback = args.feedback?.[id];
    return `Section id: ${id}\nTitle: ${SECTION_TITLE[id]}\nWhat to write: ${SECTION_BRIEF[id]}${feedback ? `\nYour previous answer for this section was rejected: ${feedback}` : ""}\nText:\n${text}`;
  });
  return `Company: ${args.company}. In the bullets, call it by its common short name (for example "Amazon" or "Apple"), not the legal name with Inc. or Corp. Filing: ${args.form} filed ${args.filed}.\n\n${parts.join("\n\n---\n\n")}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Checks

const ADVICE = /\b(?:should (?:you )?(?:buy|sell|hold|invest)|(?:buy|sell|hold) (?:the |this |its )?(?:stock|shares)|invest in (?:the |this )?(?:stock|company|shares)|we recommend|undervalued|overvalued|good investment|bad investment|price target|buy rating)\b/i;

/** Sentences that describe every company, not this one. Allowed only when they carry a concrete figure. */
const GENERIC_BULLET = [
  /\b(?:war|terrorism|geopolitical events?|natural disasters?|public health)\b/i,
  /\b(?:general|global|regional|adverse) economic (?:conditions|downturns?)\b/i,
  /\bvarious (?:risks|factors|laws|regulations)\b/i,
  /\bcould (?:materially )?(?:adversely )?(?:affect|harm) (?:its|the company's) (?:business|operations|results)\.?$/i,
  /\bstock price (?:may|could|can) (?:be )?volatile\b/i,
  /\b(?:analyst reports|social media|speculation)\b/i,
  /\bpreparation of financial statements\b|\bin conformity with (?:gaap|accounting)\b|\bfirst-in, first-out\b|\blower of cost\b/i,
];

const BAD_START = /^(?:and|or|but|which|that|including|such as|as well as|with|while|because|of|in|on|for)\b/i;
const VERB = /\b(?:is|are|was|were|has|have|had|be|been|being|will|would|could|can|may|might|must|sell|sells|make|makes|earn|earns|depend|depends|rely|relies|operate|operates|offer|offers|generate|generates|include|includes|serve|serves|provide|provides|use|uses|report|reports|reported|expect|expects|face|faces|grow|grew|rise|rose|fall|fell|decline|declined|increase|increased|decrease|decreased|reach|reached|total|totaled|account|accounted|represent|represents|represented|run|runs|build|builds|own|owns|pay|pays|paid|drive|drives|driven|lead|led|spend|spent|invest|invested|compete|competes|depend|require|requires|expand|expanded)\b|\w{4,}ed\b/i;

function words(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((word) => word.length > 3);
}

function similar(a: string, b: string): boolean {
  // Two bullets that carry different figures are different facts, however alike their wording.
  const figures = (text: string) => numbersOf(text).filter((n) => n.includes(".") || (Number(n) >= 100 && !(Number(n) >= 1990 && Number(n) <= 2100)));
  const numbersA = new Set(figures(a));
  const numbersB = figures(b);
  if (numbersA.size && numbersB.length && !numbersB.some((n) => numbersA.has(n))) return false;
  const left = new Set(words(a));
  const right = new Set(words(b));
  if (!left.size || !right.size) return false;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return shared / Math.min(left.size, right.size) > 0.7;
}

function numbersOf(text: string): string[] {
  return (text.replace(/(\d),(?=\d{3}\b)/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n)));
}

/**
 * Numbers the source supports: each one as written, plus the same figure restated in other units
 * (a table's "716,924" million is "$716.9 billion" in prose; "$1,805,000" is "$1.8 million").
 */
export function knownNumbers(source: string): Set<string> {
  const known = new Set(numbersOf(source));
  for (const raw of source.replace(/(\d),(?=\d{3}\b)/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []) {
    const value = Number(raw);
    if (!(value >= 1000)) continue;
    for (const divisor of [1e3, 1e6, 1e9]) for (const digits of [0, 1, 2]) known.add(String(Number((value / divisor).toFixed(digits))));
  }
  return known;
}

export type Rejection = { bullet: string; reason: string };

/** Why a bullet is not good enough, or null when it is. */
export function bulletProblem(id: SectionId, bullet: string, known: Set<string>): string | null {
  const count = bullet.split(/\s+/).length;
  if (count > 45) return "too long";
  if (count < (id === "risks" ? 12 : 8)) return id === "risks" ? "too short to say what the risk is and why it matters" : "too short";
  if (!/^[A-Z0-9$“"]/.test(bullet) || BAD_START.test(bullet)) return "not a complete sentence (bad start)";
  if (!/[.!?]$/.test(bullet) || /…|\.\.\./.test(bullet)) return "not a complete sentence (bad ending)";
  if ((bullet.match(/\(/g) ?? []).length !== (bullet.match(/\)/g) ?? []).length) return "unbalanced parentheses";
  if (!VERB.test(bullet)) return "fragment with no verb";
  if (ADVICE.test(bullet)) return "contains advice";
  const hasFigure = /\d/.test(bullet);
  if (!hasFigure && GENERIC_BULLET.some((pattern) => pattern.test(bullet))) return "generic boilerplate that fits any company";
  if (id === "mdna" && /\b(?:preparation of financial statements|estimates and assumptions|accounting policy|critical accounting)\b/i.test(bullet)) return "accounting boilerplate, not results";
  if (!numbersOf(bullet).every((n) => known.has(n))) return "contains a number that is not in the filing text";
  return null;
}

/** Checks a section's bullets. Returns what survived and why the rest did not. */
export function checkBullets(id: SectionId, source: string, bullets: unknown): { kept: string[]; rejected: Rejection[] } {
  const kept: string[] = [];
  const rejected: Rejection[] = [];
  if (!Array.isArray(bullets)) return { kept, rejected };
  const known = knownNumbers(source);
  for (const raw of bullets) {
    if (typeof raw !== "string") continue;
    const bullet = raw.replace(/^[\s•\-*\d.)]+(?=[A-Z$“"])/, "").replace(/\s+/g, " ").trim();
    const reason = bulletProblem(id, bullet, known) ?? (kept.some((other) => similar(other, bullet)) ? "duplicates another bullet" : null);
    if (reason) rejected.push({ bullet, reason });
    else kept.push(bullet);
  }
  return { kept: kept.slice(0, 6), rejected };
}

/** The "what this means for you" line: educational, no numbers, no advice. */
export function checkMeans(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\s+/g, " ").trim();
  const count = text.split(" ").length;
  if (count < 8 || count > 40 || !/[.!?]$/.test(text) || !/^[A-Z]/.test(text)) return null;
  if (/\d/.test(text) || ADVICE.test(text) || /\byou should\b|\bshould you\b|\bwe recommend\b/i.test(text)) return null;
  return text;
}

/** One line of feedback for a retry: the reasons, with a couple of examples. */
export function feedbackFor(rejected: Rejection[]): string {
  const reasons = [...new Set(rejected.map((item) => item.reason))].slice(0, 4).join("; ");
  const examples = rejected.slice(0, 2).map((item) => `"${item.bullet.slice(0, 90)}"`).join(", ");
  return `${rejected.length} bullet(s) failed the checks (${reasons || "too few usable bullets"}).${examples ? ` Examples: ${examples}.` : ""} Write again: complete sentences, specific to this company, no generic statements, numbers only as they appear in the text.`;
}
