const SCALE: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };

function trim(n: number): string {
  return n.toFixed(1).replace(/\.0$/, "");
}

/**
 * Display-only: "$716,924 million" reads as "$716.9 billion". The stored summary, and the check that every figure
 * in it appears in the filing, are untouched; this runs only when the text is shown. Amounts under 1,000 of their
 * unit are left alone.
 */
export function friendlyDollars(text: string): string {
  return text.replace(/\$(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s+(thousand|million|billion)\b/gi, (match, whole: string, fraction: string | undefined, unit: string) => {
    const value = Number(whole.replace(/,/g, "") + (fraction ?? ""));
    const dollars = value * SCALE[unit.toLowerCase()];
    if (!Number.isFinite(dollars) || value < 1000) return match;
    if (dollars >= 1e12) return `$${trim(dollars / 1e12)} trillion`;
    if (dollars >= 1e9) return `$${trim(dollars / 1e9)} billion`;
    return `$${trim(dollars / 1e6)} million`;
  });
}
