import type { Edge, FactorId, StorySignal } from "./engine/impact";
import type { Experience } from "./engine/types";

export type Company = {
  ticker: string;
  name: string;
  sector: string;
  industry: string;
  exchange: string;
  hq: string;
  summary: string;
  plain: string;
  marketCap: number;
  pe: number | null;
  dividendYield: number;
  annualDps: number;
  employees: number;
  price: number;
  loadings: Partial<Record<FactorId, number>>;
};

export type StoryDoc = StorySignal & {
  /** The publisher's own summary, when one exists. Live headlines often have none. */
  summary?: string;
  detail: string;
  source: string;
  sourceTier: number;
  url: string;
  hoursAgo: number;
  category: string;
  regions: string[];
  sectors: string[];
  assetClasses: string[];
  tickers: string[];
  sentiment: "positive" | "negative" | "mixed" | "neutral";
};

export type Lesson = {
  slug: string;
  title: string;
  minutes: number;
  dek: string;
  body: string[];
  quiz: { prompt: string; choices: string[]; answer: number; explain: string }[];
};

export const EDGES: Edge[] = [
  { from: "TSM", to: "NVDA", kind: "supplier", passThrough: 0.55, note: "TSMC manufactures advanced chips Nvidia designs." },
  { from: "TSM", to: "AAPL", kind: "supplier", passThrough: 0.35, note: "Apple also relies on TSMC for phone and laptop processors." },
  { from: "TSM", to: "AMD", kind: "supplier", passThrough: 0.5, note: "AMD's processors are built in the same foundry system." },
  { from: "NVDA", to: "AMD", kind: "competitor", passThrough: -0.28, note: "AMD competes with Nvidia for accelerator budgets." },
  { from: "AMD", to: "NVDA", kind: "competitor", passThrough: -0.22, note: "A Nvidia-specific win can come at AMD's expense." },
  { from: "NFLX", to: "DIS", kind: "competitor", passThrough: -0.25, note: "Streaming rivals compete for the same evening of attention." },
  { from: "NFLX", to: "SPOT", kind: "competitor", passThrough: -0.12, note: "Subscription budgets are shared across streaming and music." },
  { from: "XOM", to: "CVX", kind: "peer", passThrough: 0.72, note: "Large oil producers tend to move together when the barrel moves." },
  { from: "CVX", to: "XOM", kind: "peer", passThrough: 0.72, note: "Chevron and Exxon share the same commodity tape." },
  { from: "SBUX", to: "CMG", kind: "peer", passThrough: 0.3, note: "Restaurant chains share traffic and wage costs." },
  { from: "SPY", to: "AAPL", kind: "index", passThrough: 0.85, note: "Apple is one of the largest members of the S&P 500." },
];

export const EXPOSURE_NOTES: Record<string, Partial<Record<FactorId, string>>> = {
  DAL: { oil: "Jet fuel is one of Delta's largest costs, so pricier oil squeezes ticket margins.", market: "Travel demand usually rises and falls with the wider economy." },
  XOM: { oil: "Exxon sells oil and gas, so a higher barrel usually lifts its earnings power.", market: "Energy stocks still ride the broad market, just less tightly than software." },
  CVX: { oil: "Chevron's profits are tied to the price of the barrel." },
  NVDA: { market: "Nvidia is a high-beta stock: it has swung more than the index.", rates: "Fast-growing companies are sensitive to the discount rate investors use." },
  JPM: { rates: "Banks often earn a wider spread when interest rates are higher.", market: "A bank's book of loans follows the economy." },
  AAPL: { usd: "Apple sells worldwide, so a stronger dollar can shrink foreign revenue once it is converted.", china: "Greater China is a large piece of Apple's sales.", market: "Apple is big enough that the index and the stock often rhyme." },
  NKE: { china: "Nike sells a meaningful share of shoes and apparel in China.", usd: "Overseas sales convert into fewer dollars when the dollar is strong." },
  SBUX: { china: "Starbucks has a large store base in China, so local demand shows up in the chain." },
  NFLX: { market: "Netflix trades like a growth stock and usually moves more than the index." },
  CMG: { inflation: "Food and wage inflation can raise what it costs Chipotle to serve a bowl." },
  KO: { usd: "Coca-Cola earns much of its profit outside the United States." },
  CAT: { china: "Machinery demand in China has historically mattered for Caterpillar.", trade: "Tariffs can change the cost of heavy equipment and its inputs." },
  TSLA: { china: "China is both a major market and a factory base for Tesla.", rates: "Car loans get more expensive when rates rise." },
};

export const COMPANIES: Company[] = [
  { ticker: "AAPL", name: "Apple", sector: "Technology", industry: "Consumer electronics", exchange: "Nasdaq", hq: "Cupertino", summary: "Designs the iPhone, Mac, and a growing services business.", plain: "Apple makes the phones and laptops a lot of people already use, and it charges subscriptions on top.", marketCap: 3.4e12, pe: 32, dividendYield: 0.004, annualDps: 1.04, employees: 164000, price: 232.4, loadings: { market: 1.1, usd: -0.55, china: -0.4 } },
  { ticker: "NKE", name: "Nike", sector: "Consumer Discretionary", industry: "Footwear", exchange: "NYSE", hq: "Beaverton", summary: "Global athletic footwear and apparel brand.", plain: "Nike sells sneakers and sportswear. A lot of the business is outside the US.", marketCap: 1.28e11, pe: 22, dividendYield: 0.016, annualDps: 1.48, employees: 79000, price: 86.2, loadings: { market: 1.05, china: -0.62, usd: -0.35 } },
  { ticker: "SBUX", name: "Starbucks", sector: "Consumer Discretionary", industry: "Restaurants", exchange: "Nasdaq", hq: "Seattle", summary: "Coffee chain with a large store base in the US and China.", plain: "Starbucks is the coffee shop on the way to class, and also thousands of stores in China.", marketCap: 1.11e11, pe: 28, dividendYield: 0.024, annualDps: 2.4, employees: 381000, price: 98.15, loadings: { market: 0.95, china: -0.48 } },
  { ticker: "NFLX", name: "Netflix", sector: "Communication Services", industry: "Streaming", exchange: "Nasdaq", hq: "Los Gatos", summary: "Subscription streaming service funded mostly by membership fees.", plain: "Netflix is the app people open at night. It makes money when subscribers stay and pay.", marketCap: 3.8e11, pe: 38, dividendYield: 0, annualDps: 0, employees: 14000, price: 890, loadings: { market: 1.25, rates: -0.22 } },
  { ticker: "CMG", name: "Chipotle", sector: "Consumer Discretionary", industry: "Restaurants", exchange: "NYSE", hq: "Newport Beach", summary: "Fast-casual burrito chain with company-owned restaurants.", plain: "Chipotle sells burritos. Food costs and how many people walk in decide the year.", marketCap: 74e9, pe: 42, dividendYield: 0, annualDps: 0, employees: 130000, price: 54.3, loadings: { market: 0.9, inflation: -0.35 } },
  { ticker: "SPOT", name: "Spotify", sector: "Communication Services", industry: "Audio streaming", exchange: "NYSE", hq: "Stockholm", summary: "Music and podcast streaming, paid and ad-supported.", plain: "Spotify is where a lot of people listen. It competes for the same monthly subscription budget as video.", marketCap: 92e9, pe: 58, dividendYield: 0, annualDps: 0, employees: 7000, price: 478, loadings: { market: 1.3, rates: -0.2 } },
  { ticker: "DAL", name: "Delta Air Lines", sector: "Industrials", industry: "Airlines", exchange: "NYSE", hq: "Atlanta", summary: "US network airline. Fuel and demand drive margins.", plain: "Delta flies people. Full planes help. Expensive jet fuel hurts.", marketCap: 40e9, pe: 9, dividendYield: 0.01, annualDps: 0.6, employees: 103000, price: 62.4, loadings: { market: 1.15, oil: -0.72 } },
  { ticker: "XOM", name: "Exxon Mobil", sector: "Energy", industry: "Integrated oil", exchange: "NYSE", hq: "Houston", summary: "Produces and refines oil and gas around the world.", plain: "Exxon pumps and sells oil. When the barrel rises, its business usually looks better.", marketCap: 4.7e11, pe: 14, dividendYield: 0.033, annualDps: 3.96, employees: 62000, price: 118.2, loadings: { market: 0.75, oil: 0.88 } },
  { ticker: "NVDA", name: "Nvidia", sector: "Technology", industry: "Semiconductors", exchange: "Nasdaq", hq: "Santa Clara", summary: "Designs GPUs used for AI training and graphics.", plain: "Nvidia designs the chips used to train a lot of AI models. It does not own the factories that print them.", marketCap: 3.6e12, pe: 48, dividendYield: 0.0003, annualDps: 0.04, employees: 36000, price: 148.6, loadings: { market: 1.65, rates: -0.42 } },
  { ticker: "JPM", name: "JPMorgan Chase", sector: "Financials", industry: "Banks", exchange: "NYSE", hq: "New York", summary: "Largest US bank by assets, spanning consumers, markets, and cards.", plain: "JPMorgan is a giant bank. It earns more when the gap between loan rates and deposit rates is wide, and less when borrowers fall behind.", marketCap: 7.1e11, pe: 13, dividendYield: 0.022, annualDps: 5.2, employees: 317000, price: 248.1, loadings: { market: 1.1, rates: 0.58 } },
  { ticker: "AMD", name: "AMD", sector: "Technology", industry: "Semiconductors", exchange: "Nasdaq", hq: "Santa Clara", summary: "Designs CPUs and GPUs that compete with Intel and Nvidia.", plain: "AMD makes processors that compete with Nvidia and Intel.", marketCap: 2.3e11, pe: 36, dividendYield: 0, annualDps: 0, employees: 28000, price: 142, loadings: { market: 1.5, rates: -0.3 } },
  { ticker: "KO", name: "Coca-Cola", sector: "Consumer Staples", industry: "Beverages", exchange: "NYSE", hq: "Atlanta", summary: "Global beverage system with most profit earned abroad.", plain: "Coke sells drinks in almost every country. A stronger dollar can make those foreign profits look smaller.", marketCap: 2.9e11, pe: 25, dividendYield: 0.029, annualDps: 1.94, employees: 79000, price: 68.4, loadings: { market: 0.55, usd: -0.4 } },
  { ticker: "TSLA", name: "Tesla", sector: "Consumer Discretionary", industry: "Autos", exchange: "Nasdaq", hq: "Austin", summary: "Makes electric vehicles and energy products, with large China exposure.", plain: "Tesla sells electric cars. China and interest rates both show up in the story.", marketCap: 9e11, pe: 62, dividendYield: 0, annualDps: 0, employees: 140000, price: 280, loadings: { market: 1.5, china: -0.45, rates: -0.35 } },
  { ticker: "WMT", name: "Walmart", sector: "Consumer Staples", industry: "Retail", exchange: "NYSE", hq: "Bentonville", summary: "Largest US retailer by sales, plus a growing ad and membership business.", plain: "Walmart is where a lot of households buy groceries. It often holds up when shoppers trade down.", marketCap: 6.4e11, pe: 35, dividendYield: 0.011, annualDps: 0.9, employees: 2100000, price: 98.5, loadings: { market: 0.6, inflation: 0.15 } },
  { ticker: "MSFT", name: "Microsoft", sector: "Technology", industry: "Software", exchange: "Nasdaq", hq: "Redmond", summary: "Software, cloud, and a large stake in the AI infrastructure buildout.", plain: "Microsoft sells Windows, Office, and Azure, the cloud where many companies rent computers.", marketCap: 3.2e12, pe: 36, dividendYield: 0.007, annualDps: 3.32, employees: 228000, price: 430, loadings: { market: 1.05, rates: -0.25 } },
  { ticker: "AMZN", name: "Amazon", sector: "Consumer Discretionary", industry: "Internet retail", exchange: "Nasdaq", hq: "Seattle", summary: "Online store plus Amazon Web Services.", plain: "Amazon is the store and also a huge landlord of servers.", marketCap: 2.2e12, pe: 40, dividendYield: 0, annualDps: 0, employees: 1550000, price: 214, loadings: { market: 1.2, rates: -0.2 } },
  { ticker: "GOOGL", name: "Alphabet", sector: "Communication Services", industry: "Internet", exchange: "Nasdaq", hq: "Mountain View", summary: "Search, YouTube, and cloud, funded mostly by advertising.", plain: "Google makes money when businesses buy ads against search and video.", marketCap: 2.1e12, pe: 24, dividendYield: 0.003, annualDps: 0.8, employees: 183000, price: 176, loadings: { market: 1.1, rates: -0.2 } },
  { ticker: "META", name: "Meta", sector: "Communication Services", industry: "Social media", exchange: "Nasdaq", hq: "Menlo Park", summary: "Facebook, Instagram, and WhatsApp, monetized with ads.", plain: "Meta runs Instagram and Facebook. Advertisers pay to reach the people there.", marketCap: 1.5e12, pe: 26, dividendYield: 0.003, annualDps: 2.1, employees: 74000, price: 584, loadings: { market: 1.25, rates: -0.22 } },
  { ticker: "DIS", name: "Disney", sector: "Communication Services", industry: "Entertainment", exchange: "NYSE", hq: "Burbank", summary: "Parks, studios, and Disney+.", plain: "Disney owns parks, movies, and a streaming app that competes with Netflix.", marketCap: 2e11, pe: 20, dividendYield: 0.008, annualDps: 0.9, employees: 225000, price: 110, loadings: { market: 1.05 } },
  { ticker: "CVX", name: "Chevron", sector: "Energy", industry: "Integrated oil", exchange: "NYSE", hq: "Houston", summary: "Integrated oil producer and refiner.", plain: "Chevron, like Exxon, rises and falls with energy prices.", marketCap: 2.9e11, pe: 15, dividendYield: 0.04, annualDps: 6.5, employees: 45000, price: 155, loadings: { market: 0.8, oil: 0.84 } },
  { ticker: "BA", name: "Boeing", sector: "Industrials", industry: "Aerospace", exchange: "NYSE", hq: "Arlington", summary: "Commercial airplanes and defense programs.", plain: "Boeing builds jets. Deliveries and safety headlines move it.", marketCap: 1.3e11, pe: null, dividendYield: 0, annualDps: 0, employees: 170000, price: 176, loadings: { market: 1.2, oil: -0.15 } },
  { ticker: "CAT", name: "Caterpillar", sector: "Industrials", industry: "Machinery", exchange: "NYSE", hq: "Irving", summary: "Construction and mining equipment, sensitive to global capex and China.", plain: "Caterpillar sells the big machines used to build and mine. China and trade policy matter.", marketCap: 1.8e11, pe: 17, dividendYield: 0.016, annualDps: 5.6, employees: 113000, price: 382, loadings: { market: 1.1, china: -0.4, trade: -0.35 } },
  { ticker: "LLY", name: "Eli Lilly", sector: "Health Care", industry: "Pharmaceuticals", exchange: "NYSE", hq: "Indianapolis", summary: "Drugmaker led by diabetes and obesity medicines.", plain: "Lilly makes medicines, including drugs for diabetes and weight loss.", marketCap: 7.4e11, pe: 62, dividendYield: 0.006, annualDps: 5.2, employees: 47000, price: 820, loadings: { market: 0.7 } },
  { ticker: "V", name: "Visa", sector: "Financials", industry: "Payments", exchange: "NYSE", hq: "San Francisco", summary: "Card network that earns a fee when people spend.", plain: "Visa takes a small cut when a card is swiped. It does not lend the money.", marketCap: 5.6e11, pe: 30, dividendYield: 0.007, annualDps: 2.3, employees: 30000, price: 312, loadings: { market: 0.95 } },
  { ticker: "TSM", name: "TSMC", sector: "Technology", industry: "Foundry", exchange: "NYSE", hq: "Hsinchu", summary: "Manufactures chips designed by Nvidia, Apple, AMD, and others.", plain: "TSMC is the factory that prints many of the world's most advanced chips.", marketCap: 9.8e11, pe: 26, dividendYield: 0.015, annualDps: 2.8, employees: 76000, price: 190, loadings: { market: 1.2, china: -0.25 } },
  { ticker: "AVGO", name: "Broadcom", sector: "Technology", industry: "Semiconductors", exchange: "Nasdaq", hq: "Palo Alto", summary: "Custom chips and infrastructure software.", plain: "Broadcom sells specialized chips and software used inside big data centers.", marketCap: 1.1e12, pe: 34, dividendYield: 0.012, annualDps: 2.3, employees: 37000, price: 212, loadings: { market: 1.2, rates: -0.2 } },
  { ticker: "COST", name: "Costco", sector: "Consumer Staples", industry: "Warehouse retail", exchange: "Nasdaq", hq: "Issaquah", summary: "Membership warehouse retailer.", plain: "Costco sells groceries and household goods in bulk, and charges a membership fee.", marketCap: 4.1e11, pe: 52, dividendYield: 0.005, annualDps: 4.6, employees: 316000, price: 924, loadings: { market: 0.7 } },
  { ticker: "UNH", name: "UnitedHealth", sector: "Health Care", industry: "Managed care", exchange: "NYSE", hq: "Eden Prairie", summary: "Health insurer and care-delivery network.", plain: "UnitedHealth is a huge health insurer. Policy and medical-cost headlines matter.", marketCap: 4.8e11, pe: 20, dividendYield: 0.015, annualDps: 8.4, employees: 440000, price: 542, loadings: { market: 0.65 } },
];

export const STORIES: StoryDoc[] = [
  {
    id: "opec",
    headline: "OPEC+ surprises with a deeper supply cut",
    takeaway: "Oil producers agreed to pump less, which usually pushes the price of oil up.",
    meansForYou: "Higher oil often shows up at the gas pump within a few weeks, and it can make flights more expensive because jet fuel is a huge airline cost.",
    detail: "Delegates described the cut as insurance against a soft patch in demand. Brent rose in overnight trading. Airlines hedge some fuel, but not all of it, so a sustained move still reaches margins. Integrated producers benefit if the barrel holds the gain.",
    source: "Sample energy desk",
    sourceTier: 4,
    url: "https://example.com/ticq/opec-cut",
    hoursAgo: 5,
    category: "commodities",
    regions: ["Global"],
    sectors: ["Energy", "Industrials"],
    assetClasses: ["commodities", "equities"],
    tickers: ["XOM", "CVX", "DAL"],
    sentiment: "mixed",
    horizon: "days",
    direct: [
      { ticker: "XOM", returnShock: 0.018, note: "Exxon was named among producers that earn more if the barrel stays high." },
      { ticker: "DAL", returnShock: -0.012, note: "Delta was cited as an airline with limited fuel hedges this quarter." },
    ],
    factors: [{ factor: "oil", shock: 0.035, note: "A surprise supply cut points to higher oil prices." }],
  },
  {
    id: "fed",
    headline: "A Fed official says rate cuts can wait",
    takeaway: "Someone at the Federal Reserve said the central bank is not in a hurry to lower interest rates.",
    meansForYou: "If rates stay high, savings accounts keep paying more, but credit cards, car loans, and many student loans stay expensive.",
    detail: "The speaker pointed to inflation that is cooler but not finished. Traders marked down the odds of a near-term cut. Banks can earn a wider net interest margin when policy rates stay elevated. Long-duration growth stocks are worth a bit less when the discount rate stays high.",
    source: "Sample central bank wire",
    sourceTier: 5,
    url: "https://example.com/ticq/fed-patience",
    hoursAgo: 7,
    category: "central-banks",
    regions: ["United States"],
    sectors: ["Financials", "Technology"],
    assetClasses: ["rates", "equities"],
    tickers: ["JPM"],
    sentiment: "mixed",
    horizon: "weeks",
    direct: [{ ticker: "JPM", returnShock: 0.01, note: "JPMorgan was mentioned as a bank that benefits when rates stay higher for longer." }],
    factors: [{ factor: "rates", shock: 0.02, note: "Traders treated the comment as a nudge toward higher yields." }],
  },
  {
    id: "china",
    headline: "China retail sales miss, and global brands feel it",
    takeaway: "Shoppers in China spent less than expected, which matters for brands that sell a lot there.",
    meansForYou: "A store on your campus can look busy while the company's China stores are quiet. The stock cares about both.",
    detail: "The miss was broad across apparel and restaurants. Companies with a large Greater China mix have less room to offset it with US demand. The sample desk did not treat this as a financial-crisis story. It is a demand story.",
    source: "Sample Asia desk",
    sourceTier: 4,
    url: "https://example.com/ticq/china-retail",
    hoursAgo: 8,
    category: "macro",
    regions: ["China"],
    sectors: ["Consumer Discretionary"],
    assetClasses: ["equities"],
    tickers: ["NKE", "SBUX"],
    sentiment: "negative",
    horizon: "weeks",
    direct: [
      { ticker: "NKE", returnShock: -0.016, note: "Nike was named because Greater China is a large share of sales." },
      { ticker: "SBUX", returnShock: -0.012, note: "Starbucks was named for its China store base." },
    ],
    factors: [{ factor: "china", shock: -0.03, note: "The retail miss is a negative shock to China-sensitive demand." }],
  },
  {
    id: "tsmc",
    headline: "TSMC says advanced packaging is still tight",
    takeaway: "The factory that prints many advanced chips says one bottleneck is not gone yet.",
    meansForYou: "If you use AI tools or a new phone, this is about whether the chips inside them ship on time. It is also about companies that design those chips but do not manufacture them.",
    detail: "Management said leading-edge wafer output is improving faster than packaging capacity. Designers such as Nvidia and Apple book that packaging. A constraint does not erase demand. It can delay revenue.",
    source: "Sample tech wire",
    sourceTier: 4,
    url: "https://example.com/ticq/tsmc-packaging",
    hoursAgo: 6,
    category: "earnings",
    regions: ["Asia"],
    sectors: ["Technology"],
    assetClasses: ["equities"],
    tickers: ["TSM", "NVDA", "AAPL"],
    sentiment: "negative",
    horizon: "weeks",
    direct: [{ ticker: "TSM", returnShock: -0.02, note: "TSMC said advanced packaging remains the tight step." }],
    factors: [],
  },
  {
    id: "nflx",
    headline: "Netflix raises US prices and keeps its outlook",
    takeaway: "A US Netflix subscription is about to cost more, and the company did not cut its forecast.",
    meansForYou: "If you subscribe, the bill goes up. If people mostly stay, the company collects more from the same audience.",
    detail: "The increase is a few dollars on the standard plan. Management said churn after the last increase was contained. Advertising-tier growth was left unchanged. Rivals were not given a matching price move in this sample.",
    source: "Sample media desk",
    sourceTier: 4,
    url: "https://example.com/ticq/netflix-price",
    hoursAgo: 9,
    category: "earnings",
    regions: ["United States"],
    sectors: ["Communication Services"],
    assetClasses: ["equities"],
    tickers: ["NFLX"],
    sentiment: "positive",
    horizon: "days",
    direct: [{ ticker: "NFLX", returnShock: 0.02, note: "Netflix raised prices and kept guidance." }],
    factors: [],
  },
  {
    id: "dollar",
    headline: "The dollar strengthens after the rates remark",
    takeaway: "The US dollar rose against other major currencies.",
    meansForYou: "A stronger dollar can make imported goods a bit cheaper at home, and it can make a global company's foreign sales worth less once they are counted in dollars.",
    detail: "The move followed the rates comment rather than a separate data surprise. Multinationals with unhedged foreign revenue see translation effects. It is an accounting and competitive effect, not a judgment on the product.",
    source: "Sample FX desk",
    sourceTier: 3,
    url: "https://example.com/ticq/dollar",
    hoursAgo: 4,
    category: "fx",
    regions: ["Global"],
    sectors: ["Technology", "Consumer Discretionary"],
    assetClasses: ["fx", "equities"],
    tickers: ["AAPL", "NKE"],
    sentiment: "mixed",
    horizon: "days",
    direct: [],
    factors: [{ factor: "usd", shock: 0.015, note: "The dollar moved higher after traders pushed rate-cut hopes out." }],
  },
  {
    id: "cards",
    headline: "JPMorgan flags a slight rise in card delinquencies",
    takeaway: "More credit-card borrowers at a giant bank are slipping behind, but the bank called it manageable.",
    meansForYou: "This is about household budgets. When more people miss card payments, it is a sign that bills are tight, and it can nick a bank's profits.",
    detail: "The increase was described as a normalization from unusually low post-pandemic levels, not a spike. Net charge-offs edged up in the card book. Management did not change the full-year guide.",
    source: "Sample banks desk",
    sourceTier: 4,
    url: "https://example.com/ticq/jpm-cards",
    hoursAgo: 10,
    category: "earnings",
    regions: ["United States"],
    sectors: ["Financials"],
    assetClasses: ["equities", "credit"],
    tickers: ["JPM"],
    sentiment: "negative",
    horizon: "days",
    direct: [{ ticker: "JPM", returnShock: -0.011, note: "JPMorgan said card delinquencies ticked up." }],
    factors: [],
  },
  {
    id: "jobs",
    headline: "Weekly jobless claims stay low ahead of next week's CPI",
    takeaway: "Few people filed for unemployment this week, so the job market still looks firm heading into the inflation report.",
    meansForYou: "A firm job market is good if you are applying for internships. It also gives the Federal Reserve less reason to rush rate cuts that would lower some borrowing costs.",
    detail: "Claims remain below the level associated with a sharp downturn. Next week's CPI is the number markets are waiting on. A hot print would reinforce the patient-Fed story. A cool print would reopen the cut debate.",
    source: "Sample macro desk",
    sourceTier: 4,
    url: "https://example.com/ticq/claims",
    hoursAgo: 3,
    category: "macro",
    regions: ["United States"],
    sectors: [],
    assetClasses: ["rates", "equities"],
    tickers: [],
    sentiment: "positive",
    horizon: "days",
    direct: [],
    factors: [
      { factor: "market", shock: 0.006, note: "A steady labor market is a small positive for the broad stock market in this sample." },
      { factor: "inflation", shock: 0.004, note: "Firm jobs keep the inflation debate alive into CPI." },
    ],
  },
];

export const LESSONS: Lesson[] = [
  {
    slug: "what-is-a-stock",
    title: "What a stock is",
    minutes: 2,
    dek: "A share is a small piece of a business, not a lottery ticket.",
    body: [
      "When you buy a stock, you buy a slice of a company. If the company has a million shares and you buy one, you own one millionth of the equity. You do not own the office chairs. You own a claim on what is left after the company pays its bills.",
      "The price on the screen is the last trade between two people, not a price the company sets. It moves when the crowd changes its mind about profits, risk, or how much it will pay for those profits. A single tick is the smallest price step. Ticq is about explaining the moves that are bigger than a tick.",
      "Companies can pay a dividend, which is cash sent to shareholders, or reinvest the money. A rising price is not the same thing as a healthy business, and a falling price is not proof the product is bad. Earnings are the profit. Guidance is what management says it expects next.",
      "Margin is what is left from a sale after a set of costs. An airline can fly full planes and still earn less if fuel, a cost, jumps. That is the kind of chain you will see in the brief.",
    ],
    quiz: [
      { prompt: "A stock price is best described as", choices: ["A price the company sets each morning", "The latest trade between buyers and sellers", "A guaranteed future value"], answer: 1, explain: "The quote is the last trade. The company does not post a daily official price." },
      { prompt: "A dividend is", choices: ["A loan from the bank", "Cash a company pays to shareholders", "A fee you pay the exchange"], answer: 1, explain: "Dividends are distributions, usually from profits. They are not guaranteed." },
    ],
  },
  {
    slug: "etfs",
    title: "ETFs",
    minutes: 2,
    dek: "One purchase, a whole basket.",
    body: [
      "An ETF, an exchange-traded fund, is a basket of investments that trades like a stock. You can buy or sell it through the day. Inside, it might hold hundreds of companies, a stack of bonds, or a commodity.",
      "Most ETFs are designed to track an index. The fund charges a fee, often a few hundredths of a percent a year. That fee is the main structural cost. You still face the risk of whatever is inside the basket.",
      "An ETF is not automatically safe. A single-sector ETF can be more concentrated than a stock you picked carefully. Read the holdings. If the top ten names are most of the fund, you own those names.",
      "People use ETFs when they want the market, or a slice of it, without researching every company. Ticq's screener and lessons sit next to that choice. They do not tell you which fund to buy.",
    ],
    quiz: [
      { prompt: "An ETF trades", choices: ["Only once a day after the close", "Through the day, like a stock", "Only when the company pays a dividend"], answer: 1, explain: "Exchange-traded means you can buy and sell shares while the market is open." },
      { prompt: "The main built-in cost of a plain index ETF is usually", choices: ["A large sales commission to the company", "A small annual fee", "A penalty if the market falls"], answer: 1, explain: "Expense ratios on broad ETFs are often very small. Market risk is separate from the fee." },
    ],
  },
  {
    slug: "index-funds",
    title: "Index funds",
    minutes: 2,
    dek: "Match the market instead of trying to outguess it.",
    body: [
      "An index is a list. The S&P 500 is a list of large US companies, weighted so bigger companies count more. An index fund buys that list. It does not try to pick the winner.",
      "The bet is simple: owning a wide list for a long time has historically beaten most people who hop in and out. It will not do that every year. An index fund falls when the list falls. Diversification reduces the damage from one company. It does not remove market declines.",
      "Index funds and ETFs overlap. Some index funds trade once a day. Some are ETFs. The idea is the same. Costs matter because they are taken every year, in good years and bad.",
      "If a headline says the S&P 500 rose, an S&P index fund rose with it, before fees. That is why Ticq shows a benchmark next to a portfolio. It is a yardstick, not a dare.",
    ],
    quiz: [
      { prompt: "An S&P 500 index fund tries to", choices: ["Beat the S&P 500 by picking the best 20 stocks", "Match the S&P 500", "Hold only companies that pay dividends"], answer: 1, explain: "The job of the fund is to track the index, not to outsmart it." },
      { prompt: "Diversifying with an index fund", choices: ["Eliminates the chance of loss", "Reduces the impact of any one company", "Guarantees a positive year"], answer: 1, explain: "One failure matters less. The whole market can still decline." },
    ],
  },
  {
    slug: "interest-rates",
    title: "Interest rates",
    minutes: 2,
    dek: "The price of borrowing, and the discount on the future.",
    body: [
      "An interest rate is the price of using someone else's money. The Federal Reserve, through the FOMC, sets a policy rate that influences other rates. A basis point is 0.01 percentage point. 25 basis points is a quarter of a percent.",
      "When policy rates are high, savings accounts tend to pay more, and credit cards, car loans, and many student loans cost more. Companies also feel it. A bank may earn a wider spread. A company whose profits are expected far in the future can be worth less today, because those future dollars are discounted more.",
      "The yield on a Treasury note is the return a lender accepts to lend to the US government. When yields jump, borrowing across the economy often gets more expensive. Ticq treats a rates shock as a factor and estimates which holdings have actually moved with yields in the sample history.",
      "A comment from one official is not a decision. The brief will say what changed in the odds, and what that has meant for savings and loans, without telling you to trade.",
    ],
    quiz: [
      { prompt: "25 basis points equals", choices: ["2.5%", "0.25%", "25%"], answer: 1, explain: "A basis point is 0.01 percentage point, so 25 of them is 0.25%." },
      { prompt: "Higher policy rates often", choices: ["Lower credit-card rates the same day", "Keep many borrowing costs elevated and lift some savings yields", "Guarantee stock prices fall"], answer: 1, explain: "Borrowing tends to stay expensive and savings rates tend to be higher. Stocks are not on a switch." },
    ],
  },
  {
    slug: "inflation",
    title: "Inflation",
    minutes: 2,
    dek: "How fast everyday prices rise.",
    body: [
      "Inflation is the rate at which prices rise. If inflation is 3%, a basket of goods that cost 100 last year costs about 103 this year. Your wages may or may not have kept up. That gap is what people feel.",
      "CPI is a common report of consumer prices. Markets care because the Federal Reserve cares. Hot inflation makes rate cuts less likely. Cool inflation does the opposite. Rent, groceries, and gas are the pieces students usually notice first.",
      "Companies experience inflation as costs. A restaurant pays more for food and wages. It can raise menu prices, accept a thinner margin, or both. A commodity producer sometimes benefits when the thing it sells is the thing getting more expensive.",
      "Ticq's calendar puts CPI next to the brief so you can see the report before you only see the reaction. The number is a measurement, not a moral verdict.",
    ],
    quiz: [
      { prompt: "Inflation measures", choices: ["How fast prices are rising", "How many shares a company has", "The dividend yield"], answer: 0, explain: "Inflation is the pace of price increases, often summarized by CPI." },
      { prompt: "A hot CPI print often", choices: ["Makes near-term rate cuts more likely", "Makes near-term rate cuts less likely", "Cancels the jobs report"], answer: 1, explain: "The Fed has used high inflation as a reason to keep policy tight." },
    ],
  },
  {
    slug: "compound-interest",
    title: "Compound interest",
    minutes: 2,
    dek: "Returns on your contributions, and on the returns.",
    body: [
      "Compounding means you earn a return on money you added and on the growth already there. Fifty dollars a month does not look like much. Left alone at a steady rate, the contributions and the growth stack. The calculator in Learn draws that picture.",
      "The picture is an illustration. It assumes a constant rate, contributions at the end of each month, and no fees or taxes. Real accounts do not move in a straight line. A year can be negative. The point of the chart is to see the difference between money you put in and growth on top, not to promise a balance.",
      "Starting earlier matters because time, not a heroic monthly number, does a lot of the work. Missing a month is not a failure. The habit is the variable you control. The market return is the variable you do not.",
      "If a pitch says a result is guaranteed, walk away. Ticq's calculator lists its assumptions in the details on purpose.",
    ],
    quiz: [
      { prompt: "Compounding means", choices: ["You only earn a return on new deposits", "You can earn a return on prior growth as well", "The bank doubles your money every year"], answer: 1, explain: "Growth stays in the account and can itself grow. Nothing doubles on a schedule." },
      { prompt: "The Learn calculator is", choices: ["A forecast of your personal account", "An illustration under stated assumptions", "A recommendation of a fund"], answer: 1, explain: "It shows arithmetic with a constant rate. It is not a promise." },
    ],
  },
  {
    slug: "roth-ira",
    title: "Roth IRA basics",
    minutes: 2,
    dek: "A retirement account with rules, not a magic ticker.",
    body: [
      "A Roth IRA is an individual retirement account you fund with money that has already been taxed. If you follow the rules, qualified withdrawals in retirement are tax-free. That includes the growth. There are income limits and annual contribution caps. Those limits change, so check a current official source before you act.",
      "The account is a container. Inside it you still choose investments: a stock, an ETF, an index fund, or cash. The Roth label does not make a risky stock safe. It changes the tax treatment of money that stays in the account.",
      "You can withdraw contributions, not the earnings, more flexibly than a traditional IRA, but the details have exceptions and penalties. This lesson is a map of the idea. It is not tax advice, and Ticq will not tell you whether you qualify.",
      "For a student, the useful question is often: do I have earned income, and can I leave the money alone? If the answer is no, a Roth can wait. The brief will still be here.",
    ],
    quiz: [
      { prompt: "A Roth IRA is", choices: ["A stock you have to buy", "A retirement account with tax rules", "A type of student loan"], answer: 1, explain: "It is an account. You still choose what to hold inside it." },
      { prompt: "Qualified Roth withdrawals in retirement are generally", choices: ["Taxed as ordinary income", "Tax-free if the rules are met", "Guaranteed by the Federal Reserve"], answer: 1, explain: "The tax-free treatment is the point of a Roth, and it depends on following the rules." },
    ],
  },
  {
    slug: "reading-charts",
    title: "How to read a stock chart",
    minutes: 2,
    dek: "Price, time, and a few tools that describe the past.",
    body: [
      "A candlestick shows the open, high, low, and close for a period. The body is open to close. The wicks are the extremes. Green or red only says whether the close was above or below the open. It does not say whether the company had a good year.",
      "A moving average is the average close over a window, such as 20 or 50 days. It hides some noise. Price above a rising average has been an uptrend in that window. It can reverse without asking.",
      "RSI is a 0 to 100 gauge of recent gains versus losses. MACD compares two moving averages. Both are descriptions of recent prices. They do not know the news. Ticq puts them behind See details so the plain takeaway stays in front.",
      "Volume is how many shares traded. A large move on unusual volume gets more attention because more people agreed to trade. Beta, volatility, and drawdown are related ideas: how much a stock has moved with a factor, how bumpy the path was, and how far it fell from a high.",
    ],
    quiz: [
      { prompt: "A candlestick body shows", choices: ["Open to close", "Only the dividend", "The P/E ratio"], answer: 0, explain: "The body spans the open and the close. Wicks show the high and low." },
      { prompt: "RSI and MACD", choices: ["Guarantee the next move", "Describe recent price behavior", "Are set by the Federal Reserve"], answer: 1, explain: "They are calculations on past prices. They are not forecasts." },
    ],
  },
  {
    slug: "diversification",
    title: "Diversification",
    minutes: 2,
    dek: "Do not let one story decide the whole pile.",
    body: [
      "Diversification means spreading money so that one company, one sector, or one country is not the entire outcome. If all of your practice portfolio is one chip stock, a packaging headline is your whole week. If you also hold a bank, a retailer, and an oil producer, that headline is one chapter.",
      "Ticq's diversification score is arithmetic. It uses the Herfindahl index, the sum of squared weights. One holding scores low. Equal weights across many groups score higher. A high score is not a trophy and a low score is not an order to sell.",
      "You can be diversified and still lose money. In a broad selloff, correlations rise and different stocks fall together. That is why the risk panel also shows drawdown and beta to the market. Spread reduces idiosyncratic shock. It does not cancel the market.",
      "Concentration is a choice people make on purpose, especially in a practice book where the point is to learn. Name it. The insights page will name it too, in plain language, with the weights behind See details.",
    ],
    quiz: [
      { prompt: "Diversification mainly reduces", choices: ["The chance that one company decides everything", "All chance of loss", "Taxes automatically"], answer: 0, explain: "It spreads company-specific risk. The market can still fall." },
      { prompt: "A diversification score", choices: ["Tells you what to buy tomorrow", "Describes how concentrated the current mix is", "Is a credit score"], answer: 1, explain: "It is a description of weights, not a recommendation." },
    ],
  },
];

export function lessonScript(lesson: Lesson): string {
  return `${lesson.title}. ${lesson.dek} ${lesson.body.join(" ")}`;
}

export function suggestedLessons(experience: Experience): Lesson[] {
  const order =
    experience === "new"
      ? ["what-is-a-stock", "etfs", "index-funds", "compound-interest", "diversification"]
      : experience === "learning"
        ? ["interest-rates", "inflation", "reading-charts", "diversification", "roth-ira"]
        : ["reading-charts", "interest-rates", "diversification", "inflation"];
  return order.map((slug) => LESSONS.find((lesson) => lesson.slug === slug)).filter((lesson): lesson is Lesson => Boolean(lesson));
}

export const SECTORS = [
  "Technology",
  "Health Care",
  "Financials",
  "Energy",
  "Consumer Discretionary",
  "Consumer Staples",
  "Industrials",
  "Materials",
  "Utilities",
  "Real Estate",
  "Communication Services",
];

export const REGIONS = ["United States", "Europe", "United Kingdom", "Japan", "China", "Emerging markets", "Global"];
