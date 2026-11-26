export type Asset = "XAU";

export type ExchangeId =
  | "mt5"
  | "bullion"
  | "goldapi"
  | "coinbase"
  | "kraken"
  | "okx"
  | "bitfinex"
  | "bitstamp"
  | "gemini"
  | "gate";

export const EXCHANGES: readonly ExchangeId[] = [
  "mt5",
  "bullion",
  "goldapi",
  "coinbase",
  "kraken",
  "okx",
  "bitfinex",
  "bitstamp",
  "gemini",
  "gate",
] as const;

export const EXCHANGE_LABEL: Record<ExchangeId, string> = {
  mt5: "Biquote / MT5",
  bullion: "Bullion",
  goldapi: "Gold API",
  coinbase: "Coinbase",
  kraken: "Kraken",
  okx: "OKX",
  bitfinex: "Bitfinex",
  bitstamp: "Bitstamp",
  gemini: "Gemini",
  gate: "Gate",
};

export type FeedHealthStatus =
  | "healthy"
  | "degraded"
  | "stale"
  | "disconnected"
  | "connecting";

export type TradeSide = "buy" | "sell";
export type BookSide = "bid" | "ask";
export type Cohort = "retail" | "mid" | "whale" | "mega";
export type MarketRegime = "trend" | "range" | "shock" | "drift";

export type Horizon =
  | "1s"
  | "5s"
  | "15s"
  | "1m"
  | "5m"
  | "15m"
  | "1h"
  | "4h"
  | "1d"
  | "1w"
  | "1mo";

export const HORIZONS: readonly Horizon[] = [
  "1s",
  "5s",
  "15s",
  "1m",
  "5m",
  "15m",
  "1h",
  "4h",
  "1d",
  "1w",
  "1mo",
] as const;

export const HORIZON_MS: Record<Horizon, number> = {
  "1s": 1_000,
  "5s": 5_000,
  "15s": 15_000,
  "1m": 60_000,
  "5m": 300_000,
  "15m": 900_000,
  "1h": 3_600_000,
  "4h": 14_400_000,
  "1d": 86_400_000,
  "1w": 604_800_000,
  "1mo": 2_592_000_000,
};

export const HORIZON_LABEL: Record<Horizon, string> = {
  "1s": "1 second",
  "5s": "5 seconds",
  "15s": "15 seconds",
  "1m": "1 minute",
  "5m": "5 minutes",
  "15m": "15 minutes",
  "1h": "1 hour",
  "4h": "4 hours",
  "1d": "1 day",
  "1w": "1 week",
  "1mo": "1 month",
};

export const HORIZON_SHORT: Record<Horizon, string> = {
  "1s": "1s",
  "5s": "5s",
  "15s": "15s",
  "1m": "1m",
  "5m": "5m",
  "15m": "15m",
  "1h": "1h",
  "4h": "4h",
  "1d": "1d",
  "1w": "1w",
  "1mo": "1mo",
};

export type ChartInterval = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

export const CHART_INTERVALS: readonly ChartInterval[] = [
  "1m",
  "5m",
  "15m",
  "1h",
  "4h",
  "1d",
] as const;

export interface OrderBookLevel {
  price: number;
  quantity: number;
  orders?: number;
  spoof?: boolean;
  spoofScore?: number;
}

export interface MarketTrade {
  exchangeId: ExchangeId;
  asset: Asset;
  side: TradeSide;
  price: number;
  quantity: number;
  notional: number;
  sourceTimestamp: number;
  receivedAt: number;
  cohort: Cohort;
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ExchangeQuote {
  exchangeId: ExchangeId;
  asset: Asset;
  price: number;
  bid: number | null;
  ask: number | null;
  receivedAt: number;
  status: FeedHealthStatus;
  latencyMs: number;
  messageCount: number;
}

export interface AggregatedBook {
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  bestBid: number | null;
  bestAsk: number | null;
  mid: number | null;
  spread: number | null;
  spreadBps: number | null;
}

export interface FlowWindow {
  buyNotional: number;
  sellNotional: number;
  retailNotional: number;
  midNotional: number;
  whaleNotional: number;
  megaNotional: number;
  whaleBuy: number;
  whaleSell: number;
  retailBuy: number;
  retailSell: number;
  deskBuy: number;
  deskSell: number;
  tradeCount: number;
  buyRatio: number;
  cvd: number;
}

export interface SpoofEvent {
  id: string;
  exchangeId: ExchangeId;
  asset: Asset;
  side: BookSide;
  price: number;
  quantity: number;
  dropPct: number;
  ageMs: number;
  at: number;
}

export interface StopHuntEvent {
  id: string;
  asset: Asset;
  kind: "high" | "low";
  sweptPrice: number;
  revertPrice: number;
  excursionBps: number;
  at: number;
  confirmed: boolean;
}

export interface AbsorptionEvent {
  side: TradeSide;
  notional: number;
  bps: number;
  at: number;
}

export type AlertAction = "buy" | "sell" | "wait";

export interface HorizonAlert {
  horizon: Horizon;
  action: AlertAction;
  probability: number;
  hitProbability: number;
  entry: number;
  target: number;
  median: number;
  stop: number;
  movePct: number;
  riskBps: number;
  rewardBps: number;
  rr: number;
  reason: string;
}

export interface HorizonForecast {
  horizon: Horizon;
  spot: number;
  p10: number;
  p50: number;
  p90: number;
  mu: number;
  sigma: number;
  bullProbability: number;
  confidence: number;
  direction: "up" | "down" | "flat";
  expectedUsd: number;
  expectedBps: number;
  sigmaUsd: number;
  modePrice: number;
  movePct: number;
  hitProbability: number;
}

export interface EnsembleBreakdown {
  microstructure: number;
  trend: number;
  meanRevert: number;
  flow: number;
  spoofPenalty: number;
  huntPenalty: number;
  conflict: number;
  feedHealth: number;
}

export interface VolumeBin {
  price: number;
  volume: number;
  share: number;
  poc: boolean;
}

export interface ExpiryBin {
  price: number;
  share: number;
  mode: boolean;
}

export interface HorizonConsensus {
  buy: number;
  sell: number;
  wait: number;
  lean: "buy" | "sell" | "mixed";
}

export interface VenueSpread {
  exchangeId: ExchangeId;
  price: number;
  bps: number;
  latencyMs: number;
}

export interface PredictionSnapshot {
  asset: Asset;
  spot: number;
  mid: number;
  microprice: number;
  generatedAt: number;
  horizons: Record<Horizon, HorizonForecast>;
  breakdown: EnsembleBreakdown;
  conviction: number;
  decision: "enter" | "arm" | "hold" | "reduce" | "exit";
  blocked: boolean;
  coherence: number;
  paths: number[][];
  regime: MarketRegime;
  regimeLabel: string;
  basisBps: number;
  cvd: number;
  ofi: number;
  invalidation: number;
  absorption: AbsorptionEvent | null;
  profile: VolumeBin[];
  narrative: string;
  focusHorizon: Horizon;
  fairValue: number;
  quantiles: { p10: number[]; p50: number[]; p90: number[] };
  cohort: { retail: number; whale: number; desk: number };
  pairRatio: number;
  pairDelta: number;
  alerts: Record<Horizon, HorizonAlert>;
  consensus: HorizonConsensus;
  expiryBins: ExpiryBin[];
  modePrice: number;
}

export interface WatchSample {
  t: number;
  price: number;
  expected: number;
}

export interface WatchSession {
  id: string;
  asset: Asset;
  horizon: Horizon;
  t0: number;
  t1: number;
  spot0: number;
  p10: number;
  p50: number;
  p90: number;
  samples: WatchSample[];
}

export interface WatchSettle {
  id: string;
  asset: Asset;
  horizon: Horizon;
  t0: number;
  t1: number;
  spot0: number;
  p50: number;
  close: number;
  expectedBps: number;
  realizedBps: number;
  dirHit: boolean;
  bandHit: boolean;
  trackingBps: number;
}

export interface VenueLead {
  exchangeId: ExchangeId;
  impulseBps: number;
  consensus: number;
  lagMs: number;
}

export interface CalibrationBucket {
  horizon: Horizon;
  samples: number;
  directionHits: number;
  bandHits: number;
}

export interface Ticker24h {
  last: number;
  changePct: number;
  high: number;
  low: number;
  volume: number;
}
