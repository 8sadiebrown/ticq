export type BookKind = "practice" | "real";
export type PortfolioView = "practice" | "real" | "combined";
export type Direction = "positive" | "negative" | "mixed";
export type Horizon = "intraday" | "days" | "weeks";
export type Experience = "new" | "learning" | "professional";

export type Position = {
  ticker: string;
  shares: number;
  avgCost: number;
  book: BookKind;
  /** ISO date the lot was opened. Used for wash-sale education, not tax advice. */
  openedAt?: string;
};

export type ScopedPosition = {
  ticker: string;
  shares: number;
  avgCost: number;
  books: BookKind[];
  openedAt?: string;
};

export type BookState = {
  kind: BookKind;
  cash: number;
  positions: Position[];
};

/** Which books a person keeps, and which slice they are looking at. */
export type UserBooks = {
  usePractice: boolean;
  useReal: boolean;
  view: PortfolioView;
};

export const NOT_ADVICE =
  "Ticq is for education and information. It is not financial, investment, tax, or legal advice, and nothing here is a recommendation to buy or sell any security. Impact figures, practice results, and calculator illustrations are not guarantees.";
