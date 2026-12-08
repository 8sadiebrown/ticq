export type Candle = { date: string; open: number; high: number; low: number; close: number; volume: number };

export function sma(values: number[], period: number): (number | null)[] {
  return values.map((_, index) => {
    if (index + 1 < period) return null;
    let sum = 0;
    for (let i = index - period + 1; i <= index; i++) sum += values[i];
    return sum / period;
  });
}

export function rsi(closes: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = closes.map(() => null);
  if (closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gain += diff;
    else loss -= diff;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  out[period] = rsiValue(avgGain, avgLoss);
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(diff, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-diff, 0)) / period;
    out[i] = rsiValue(avgGain, avgLoss);
  }
  return out;
}

function rsiValue(avgGain: number, avgLoss: number): number {
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function macd(closes: number[], fast = 12, slow = 26, signalPeriod = 9): {
  macd: (number | null)[];
  signal: (number | null)[];
  histogram: (number | null)[];
} {
  const emaFast = ema(closes, fast);
  const emaSlow = ema(closes, slow);
  const line = closes.map((_, index) => {
    if (emaFast[index] === null || emaSlow[index] === null) return null;
    return (emaFast[index] as number) - (emaSlow[index] as number);
  });
  const signal = emaNullable(line, signalPeriod);
  const histogram = line.map((value, index) => {
    if (value === null || signal[index] === null) return null;
    return value - (signal[index] as number);
  });
  return { macd: line, signal, histogram };
}

export function ema(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = values.map(() => null);
  if (values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let prev = sum / period;
  out[period - 1] = prev;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function emaNullable(values: (number | null)[], period: number): (number | null)[] {
  const out: (number | null)[] = values.map(() => null);
  const ready: number[] = [];
  const indexOf: number[] = [];
  values.forEach((value, index) => {
    if (value !== null) {
      ready.push(value);
      indexOf.push(index);
    }
  });
  const smooth = ema(ready, period);
  smooth.forEach((value, index) => {
    if (value !== null) out[indexOf[index]] = value;
  });
  return out;
}

export type ScreenerRow = {
  ticker: string;
  name: string;
  sector: string;
  marketCap: number | null;
  pe: number | null;
  dividendYield: number | null;
  changePct: number | null;
};

export type ScreenerFilters = {
  sector?: string;
  minCap?: number;
  maxCap?: number;
  maxPe?: number;
  minYield?: number;
  minChange?: number;
  maxChange?: number;
  query?: string;
};

export function screenStocks(rows: ScreenerRow[], filters: ScreenerFilters): ScreenerRow[] {
  const query = filters.query?.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.sector && row.sector !== filters.sector) return false;
    // A row with no figure for an active filter cannot pass it.
    if (filters.minCap !== undefined && (row.marketCap === null || row.marketCap < filters.minCap)) return false;
    if (filters.maxCap !== undefined && (row.marketCap === null || row.marketCap > filters.maxCap)) return false;
    if (filters.maxPe !== undefined) {
      if (row.pe === null || row.pe > filters.maxPe) return false;
    }
    if (filters.minYield !== undefined && (row.dividendYield === null || row.dividendYield < filters.minYield)) return false;
    if (filters.minChange !== undefined && (row.changePct === null || row.changePct < filters.minChange)) return false;
    if (filters.maxChange !== undefined && (row.changePct === null || row.changePct > filters.maxChange)) return false;
    if (query && !`${row.ticker} ${row.name}`.toLowerCase().includes(query)) return false;
    return true;
  });
}

export function compoundGrowth(input: {
  initial?: number;
  monthly: number;
  years: number;
  annualReturn: number;
}): {
  futureValue: number;
  contributed: number;
  growth: number;
  series: { month: number; value: number; contributed: number }[];
  assumptions: string[];
} {
  const initial = input.initial ?? 0;
  const months = Math.max(0, Math.round(input.years * 12));
  const rate = input.annualReturn / 12;
  let value = initial;
  let contributed = initial;
  const series = [{ month: 0, value, contributed }];
  for (let month = 1; month <= months; month++) {
    value = value * (1 + rate) + input.monthly;
    contributed += input.monthly;
    series.push({ month, value, contributed });
  }
  return {
    futureValue: value,
    contributed,
    growth: value - contributed,
    series,
    assumptions: [
      "The annual rate is constant and compounded monthly.",
      "Contributions are added at the end of each month.",
      "Fees, taxes, and inflation are not included.",
      "This is an illustration, not a forecast of what your account will do.",
    ],
  };
}

export type QuizQuestion = {
  id: string;
  prompt: string;
  choices: string[];
  answerIndex: number;
  explain: string;
};

export type QuizStory = {
  id: string;
  headline: string;
  takeaway: string;
  category: string;
  tickers: string[];
  sentiment: string;
};

export function generateDailyQuiz(stories: QuizStory[], dateKey: string): QuizQuestion[] {
  if (stories.length === 0) return [];
  const ordered = [...stories].sort((a, b) => {
    const ha = hash(`${dateKey}:${a.id}`);
    const hb = hash(`${dateKey}:${b.id}`);
    return ha - hb;
  });
  const picked = ordered.slice(0, Math.min(3, ordered.length));
  return picked.map((story, index) => {
    if (index === 0) {
      const wrong = ordered.filter((item) => item.id !== story.id).slice(0, 3);
      const choices = shuffle([story.headline, ...wrong.map((item) => item.headline)], hash(story.id + dateKey));
      return {
        id: `${dateKey}:${story.id}:headline`,
        prompt: `Which headline matches this plain-English takeaway? “${story.takeaway}”`,
        choices,
        answerIndex: choices.indexOf(story.headline),
        explain: story.takeaway,
      };
    }
    if (index === 1) {
      const choices = ["positive", "negative", "mixed", "neutral"];
      return {
        id: `${dateKey}:${story.id}:sentiment`,
        prompt: `How does Ticq label the tone of “${story.headline}”?`,
        choices,
        answerIndex: Math.max(0, choices.indexOf(story.sentiment)),
        explain: `The label is ${story.sentiment}. Tone is a reading aid, not a trading signal.`,
      };
    }
    const ticker = story.tickers[0] ?? "none";
    const decoys = ["AAPL", "XOM", "JPM", "DAL", "NVDA"].filter((item) => item !== ticker).slice(0, 3);
    const choices = shuffle([ticker, ...decoys], hash(story.id + "t" + dateKey));
    return {
      id: `${dateKey}:${story.id}:ticker`,
      prompt: `Which ticker is named in “${story.headline}”?`,
      choices,
      answerIndex: choices.indexOf(ticker),
      explain: ticker === "none" ? "This story does not name a single ticker." : `${ticker} is the ticker attached to the story.`,
    };
  });
}

export function scoreQuiz(questions: QuizQuestion[], answers: number[]): { correct: number; total: number } {
  let correct = 0;
  questions.forEach((question, index) => {
    if (answers[index] === question.answerIndex) correct += 1;
  });
  return { correct, total: questions.length };
}

export function nextStreak(
  state: { streak: number; lastQuizDate: string | null },
  today: string,
): { streak: number; alreadyDone: boolean } {
  if (state.lastQuizDate === today) return { streak: state.streak, alreadyDone: true };
  if (state.lastQuizDate) {
    const [year, month, day] = state.lastQuizDate.split("-").map(Number);
    const next = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
    if (next === today) return { streak: state.streak + 1, alreadyDone: false };
  }
  return { streak: 1, alreadyDone: false };
}

export function badgesFor(input: { quizzes: number; streak: number; perfect: boolean; lessons: number }): string[] {
  const badges: string[] = [];
  if (input.quizzes >= 1) badges.push("first-quiz");
  if (input.streak >= 3) badges.push("streak-3");
  if (input.streak >= 7) badges.push("streak-7");
  if (input.perfect) badges.push("perfect-quiz");
  if (input.lessons >= 1) badges.push("first-lesson");
  if (input.lessons >= 5) badges.push("five-lessons");
  return badges;
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function buildBriefScripts(input: {
  dateLabel: string;
  firstName: string;
  stories: { headline: string; takeaway: string }[];
  portfolioLine: string;
}): { full: string; quick: string } {
  const greeting = `Good morning ${input.firstName}. This is your Ticq 7am Brief for ${input.dateLabel}.`;
  const fullStories = input.stories
    .map((story, index) => `Story ${index + 1}. ${story.headline}.${story.takeaway ? ` ${story.takeaway}` : ""}`)
    .join(" ");
  const outro =
    "That is your 7am Brief. Ticq is educational. It is not investment advice, and nothing here is a guarantee.";
  const full = `${greeting} ${fullStories} ${input.portfolioLine} ${outro}`;
  const quickStories = input.stories
    .slice(0, 3)
    .map((story) => story.takeaway || `${story.headline}.`)
    .join(" ");
  const quick = `${greeting} In about two minutes: ${quickStories} ${input.portfolioLine} ${outro}`;
  return { full, quick };
}

export function talkingPoints(input: {
  stories: { headline: string; takeaway: string }[];
  pitch?: { ticker: string; name: string; reason: string };
}): { walkthrough: string; pitch: string | null; detail: string } {
  const top = input.stories.slice(0, 3);
  const walkthrough = top.length
    ? `If someone asks what is happening in markets, start with the plain version: ${top
        .map((story) => story.takeaway)
        .join(" ")} Then name the headlines: ${top.map((story) => story.headline).join("; ")}.`
    : "There are no stories in this brief yet.";
  const pitch = input.pitch
    ? `A practice pitch for ${input.pitch.name} (${input.pitch.ticker}): ${input.pitch.reason} Say what would prove you wrong, and say that this is a learning pitch, not a recommendation.`
    : null;
  return {
    walkthrough,
    pitch,
    detail:
      "Interview answers land better when you separate what happened, why it might matter, and what you do not know. Ticq drafts are study notes, not a script to recite as advice.",
  };
}

export function explainMove(input: {
  ticker: string;
  changePct: number;
  chains: { takeaway: string }[];
  sectorChange?: number;
  live?: boolean;
}): { takeaway: string; meansForYou: string; detail: string } {
  const direction = input.changePct >= 0 ? "up" : "down";
  const size = `${Math.abs(input.changePct * 100).toFixed(1)}%`;
  const basis = input.live ? "on the live quote" : "at its last price";
  if (input.chains.length === 0) {
    return {
      takeaway: `${input.ticker} is ${direction} ${size} ${basis}, and no single story in the brief maps cleanly onto it.`,
      meansForYou: "Prices move for many reasons at once. When Ticq cannot draw a chain, it says so instead of inventing one.",
      detail: input.sectorChange === undefined
        ? "No sector comparison is loaded."
        : `The related sector fund is ${input.sectorChange >= 0 ? "up" : "down"} ${Math.abs(input.sectorChange * 100).toFixed(1)}%.`,
    };
  }
  return {
    takeaway: `${input.ticker} is ${direction} ${size} ${basis}. The closest story in today's brief: ${input.chains[0].takeaway}`,
    meansForYou: "A story can line up with a move without being the only cause. Use it as a starting point for reading, not as proof.",
    detail: input.chains.map((chain) => chain.takeaway).join(" "),
  };
}

function hash(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return h >>> 0;
}

function shuffle<T>(items: T[], seed: number): T[] {
  const copy = [...items];
  let state = seed || 1;
  for (let i = copy.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
