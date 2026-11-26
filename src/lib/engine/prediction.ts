import type {
  Asset,
  Candle,
  EnsembleBreakdown,
  ExchangeQuote,
  ExpiryBin,
  FlowWindow,
  Horizon,
  HorizonAlert,
  HorizonConsensus,
  HorizonForecast,
  MarketTrade,
  PredictionSnapshot,
} from "./types";
import { HORIZON_LABEL, HORIZON_MS, HORIZONS } from "./types";
import { boxMuller, clamp, mulberry32, normalCdf } from "./math";
import {
  computeAtr,
  computeBollinger,
  computeEmaSeries,
  computeMacd,
  computeRsi,
  computeVwap,
  momentumRate,
  realizedVol,
} from "./indicators";
import { computeCompositeImbalance, type OrderFlowInput } from "./imbalance";
import { computeWeightedMicroprice, micropriceBias } from "./microprice";
import { computeConvictionScore } from "./conviction";
import type { AggregatedBook } from "./types";
import { detectRegime, regimeConfidenceAdj, regimeMuScale } from "./regime";
import { computeVolumeProfile } from "./profile";
import { venueSpreads } from "./spot";
import { detectAbsorption } from "./whale";
import { cohortLean } from "./leadlag";

const SECONDS_PER_YEAR = 365.25 * 24 * 3600;
const muEma: Partial<Record<string, number>> = {};
let lastAsset: Asset | null = null;

const NOISE_BPS: Record<Horizon, number> = {
  "1s": 0.7,
  "5s": 1.1,
  "15s": 1.8,
  "1m": 2.6,
  "5m": 4.2,
  "15m": 6.8,
  "1h": 11,
  "4h": 18,
  "1d": 34,
  "1w": 58,
  "1mo": 95,
};

export interface PredictInput {
  asset: Asset;
  spot: number;
  book: AggregatedBook;
  candles: readonly Candle[];
  flow: FlowWindow;
  quotes: readonly ExchangeQuote[];
  trades: readonly MarketTrade[];
  spoofPressure: number;
  huntPenalty: number;
  orderFlow?: OrderFlowInput;
  now: number;
  horizon: Horizon;
  trackingBps?: number | null;
  otherSpot?: number;
  change24h?: Record<Asset, number>;
}

function feedHealthScore(quotes: readonly ExchangeQuote[], now: number): number {
  if (quotes.length === 0) return 0.35;
  let live = 0;
  for (const q of quotes) {
    if (now - q.receivedAt < 8_000 && q.price > 0) live += 1;
  }
  return clamp(live / 7, 0.2, 1);
}

function periodsPerYear(intervalMs: number): number {
  return (365.25 * 24 * 3600 * 1000) / intervalMs;
}

export function runEnsemble(input: PredictInput): PredictionSnapshot {
  const { spot, book, candles, flow, quotes, trades, spoofPressure, huntPenalty, now, asset } = input;
  if (lastAsset !== asset) {
    for (const k of Object.keys(muEma)) delete muEma[k];
    lastAsset = asset;
  }
  const closes = candles.map((c) => c.close);
  const lastClose = closes[closes.length - 1] ?? spot;
  const ema20 = computeEmaSeries(closes, 20);
  const ema50 = computeEmaSeries(closes, 50);
  const ema20v = ema20[ema20.length - 1] ?? lastClose;
  const ema50v = ema50[ema50.length - 1] ?? lastClose;
  const rsi = computeRsi(closes, 14);
  const macd = computeMacd(closes);
  const bb = computeBollinger(closes, 20, 2);
  const atr = computeAtr(candles, 14);
  const vwap = computeVwap(candles);
  const intervalMs =
    candles.length >= 2 ? Math.max(60_000, candles[candles.length - 1]!.time - candles[candles.length - 2]!.time) : 60_000;
  const volAnn = realizedVol(closes, periodsPerYear(intervalMs));
  const mom = momentumRate(closes, Math.min(12, Math.max(3, closes.length - 1)));

  const composite = computeCompositeImbalance(book.bids, book.asks, 12, input.orderFlow);
  const micro = computeWeightedMicroprice(book.bids, book.asks, 12);
  const mid = book.mid ?? spot;
  const spread = book.spread ?? mid * 0.0002;
  const microVal = micro?.microprice ?? mid;
  const mpBias = micropriceBias(microVal, mid, spread);

  const avgVol =
    candles.length > 0 ? candles.slice(-20).reduce((s, c) => s + c.volume, 0) / Math.min(20, candles.length) : 1;
  const curVol = candles[candles.length - 1]?.volume ?? avgVol;

  const conviction = computeConvictionScore({
    imbalanceScore: composite.score,
    micropriceBias: mpBias,
    rsi,
    macdHistogram: macd.histogram,
    macdNormalizer: Math.max(atr * 0.15, lastClose * 0.0004),
    price: spot,
    bollingerUpper: bb.upper,
    bollingerLower: bb.lower,
    ema: ema20v,
    emaNormalizer: Math.max(atr / lastClose, 0.004),
    momentumRate: mom,
    momentumNormalizer: 0.03,
    buyRatio: flow.buyRatio,
    volumeCurrent: curVol,
    volumeAverage: avgVol,
  });

  const health = feedHealthScore(quotes, now);
  const ofiSigned = ((composite.orderFlow ?? 50) - 50) / 50;
  const imbSigned = (composite.score - 50) / 50;
  const microSigned = (mpBias - 50) / 50;
  const flowSigned = (flow.buyRatio - 0.5) * 2;
  const whaleSigned =
    flow.whaleNotional > 0 ? (flow.whaleBuy - flow.whaleSell) / Math.max(1, flow.whaleNotional) : 0;
  const trendSigned = clamp((ema20v - ema50v) / Math.max(atr, lastClose * 0.001), -1, 1);
  const vwapSigned = clamp((spot - vwap) / Math.max(atr, lastClose * 0.001), -1, 1);
  const rsiRevert = clamp((50 - rsi) / 50, -1, 1);
  const megaBoost = flow.megaNotional > 0 ? clamp(whaleSigned * 0.25, -0.25, 0.25) : 0;

  const microstructure = clamp(0.45 * ofiSigned + 0.3 * microSigned + 0.25 * imbSigned, -1, 1);
  const trend = clamp(0.6 * trendSigned + 0.4 * (mom / 0.03), -1, 1);
  const meanRevert = clamp(0.55 * rsiRevert - 0.45 * vwapSigned, -1, 1);
  const flowScore = clamp(0.5 * flowSigned + 0.35 * whaleSigned + megaBoost, -1, 1);

  const basis = venueSpreads(quotes, now);
  const regime = detectRegime(candles, volAnn, atr);
  const scale = regimeMuScale(regime.regime);
  const absorption = detectAbsorption(trades, now);

  const breakdown: EnsembleBreakdown = {
    microstructure,
    trend,
    meanRevert,
    flow: flowScore,
    spoofPenalty: spoofPressure,
    huntPenalty,
    conflict: conviction.conflictLevel,
    feedHealth: health,
  };

  const horizons = {} as Record<Horizon, HorizonForecast>;
  for (const h of HORIZONS) {
    horizons[h] = forecastHorizon({
      key: `${asset}:${h}`,
      horizon: h,
      spot,
      volAnn,
      microstructure,
      trend: trend * scale.trend,
      meanRevert: meanRevert * scale.revert,
      flowScore,
      spoofPressure,
      huntPenalty,
      conflict: conviction.conflictLevel,
      health,
      conviction: conviction.score,
      sigmaScale: scale.sigma,
      confAdj: regimeConfidenceAdj(regime.regime),
      basisBps: basis.maxBps,
      fair: microVal,
    });
  }

  const alerts = {} as Record<Horizon, HorizonAlert>;
  for (const h of HORIZONS) {
    alerts[h] = makeAlert(horizons[h]!, conviction.blocked || spoofPressure > 0.55, atr, huntPenalty > 0.15);
  }
  const consensus = scoreConsensus(alerts);

  const short = horizons["1m"]!;
  const long = horizons["1d"]!;
  const agree =
    short.direction === "flat" || long.direction === "flat" || short.direction === long.direction ? 1 : 0.82;

  const focus = horizons[input.horizon]!;
  const paths = buildPaths(spot, volAnn * scale.sigma, focus.mu, input.horizon, now);
  const dir = focus.direction;
  const invalidation =
    dir === "down"
      ? Math.max(focus.p90, bb.upper)
      : dir === "up"
        ? Math.min(focus.p10, bb.lower)
        : bb.middle;

  return {
    asset: input.asset,
    spot,
    mid,
    microprice: microVal,
    generatedAt: now,
    horizons,
    breakdown,
    conviction: conviction.score,
    decision: conviction.decision,
    blocked: conviction.blocked || spoofPressure > 0.55,
    coherence: clamp(
      (1 - conviction.conflictLevel) * health * (1 - spoofPressure * 0.5) * agree * 100,
      8,
      99.4,
    ),
    paths,
    regime: regime.regime,
    regimeLabel: regime.label,
    basisBps: basis.maxBps,
    cvd: flow.cvd,
    ofi: composite.orderFlow ?? 50,
    invalidation,
    absorption,
    profile: computeVolumeProfile(candles.slice(-80), 18),
    narrative: buildNarrative({
      horizon: input.horizon,
      spot,
      p50: focus.p50,
      modePrice: focus.modePrice,
      microstructure,
      flow,
      spoofPressure,
      huntPenalty,
      absorption,
      regimeLabel: regime.label,
      trackingBps: input.trackingBps ?? null,
      action: alerts[input.horizon]!.action,
      probability: alerts[input.horizon]!.probability,
    }),
    focusHorizon: input.horizon,
    fairValue: microVal,
    quantiles: pathQuantiles(paths),
    cohort: cohortLean(flow),
    pairRatio: pairRatio(asset, spot),
    pairDelta: pairDelta(asset, input.change24h),
    alerts,
    consensus,
    expiryBins: buildExpiryBins(focus.p50, focus.sigma, focus.modePrice),
    modePrice: focus.modePrice,
  };
}

function forecastHorizon(args: {
  key: string;
  horizon: Horizon;
  spot: number;
  volAnn: number;
  microstructure: number;
  trend: number;
  meanRevert: number;
  flowScore: number;
  spoofPressure: number;
  huntPenalty: number;
  conflict: number;
  health: number;
  conviction: number;
  sigmaScale: number;
  confAdj: number;
  basisBps: number;
  fair: number;
}): HorizonForecast {
  const tSec = HORIZON_MS[args.horizon] / 1000;
  const tYear = tSec / SECONDS_PER_YEAR;
  const wMicro = Math.exp(-tSec / 120);
  const wFlow = Math.exp(-tSec / 2_400);
  const wTrend = 1 - Math.exp(-tSec / 36_000);
  const wRevert = clamp(tSec / 10_800, 0, 0.6);
  const wSum = wMicro + wFlow + wTrend + wRevert || 1;
  const score = clamp(
    (args.microstructure * wMicro + args.flowScore * wFlow + args.trend * wTrend + args.meanRevert * wRevert) / wSum,
    -1,
    1,
  );

  const basisHaircut = args.basisBps > 40 ? 0.9 : 1;
  const penalty = clamp(1 - args.spoofPressure * 0.45 - args.huntPenalty * 0.5 - args.conflict * 0.25, 0.3, 1);
  const sigma =
    args.volAnn *
    Math.sqrt(Math.max(tYear, 1 / SECONDS_PER_YEAR)) *
    (1 + args.spoofPressure * 0.18) *
    args.sigmaScale;
  const amp = (0.3 + 0.52 * (Math.abs(args.conviction - 50) / 50)) * penalty * (0.75 + 0.25 * args.health) * basisHaircut;
  let mu = score * amp * 0.58 * sigma;
  const prev = muEma[args.key];
  mu = prev === undefined ? mu : prev * 0.62 + mu * 0.38;
  muEma[args.key] = mu;

  const tBlend = Math.exp(-tSec / 14);
  const drifted = args.spot * Math.exp(mu);
  const p50 = drifted + (args.fair - args.spot) * tBlend;
  const z = 1.2815515655446004;
  const p10 = p50 * Math.exp(-z * sigma);
  const p90 = p50 * Math.exp(z * sigma);
  const bullProbability = clamp(normalCdf(mu / Math.max(sigma, 1e-8)) * 100, 1, 99);
  const modePrice = p50 * Math.exp(-sigma * sigma);
  const movePct = ((modePrice - args.spot) / Math.max(args.spot, 1)) * 100;
  const hitProbability = modeHitProbability(p50, sigma, modePrice);
  const direction: HorizonForecast["direction"] =
    Math.abs(modePrice - args.spot) / args.spot < 0.00012 ? "flat" : modePrice >= args.spot ? "up" : "down";
  const confidence = clamp(
    (Math.abs(args.conviction - 50) / 50) * 55 +
      args.health * 25 +
      (1 - args.conflict) * 15 +
      (1 - args.spoofPressure) * 5 +
      args.confAdj,
    12,
    96,
  );
  return {
    horizon: args.horizon,
    spot: args.spot,
    p10,
    p50,
    p90,
    mu,
    sigma,
    bullProbability,
    confidence,
    direction,
    expectedUsd: modePrice - args.spot,
    expectedBps: ((modePrice - args.spot) / Math.max(args.spot, 1)) * 10_000,
    sigmaUsd: (p90 - p10) / 2,
    modePrice,
    movePct,
    hitProbability,
  };
}

export function makeAlert(
  f: HorizonForecast,
  blocked: boolean,
  atr: number,
  sweep: boolean,
): HorizonAlert {
  const upProb = f.bullProbability;
  const downProb = 100 - upProb;
  const short = HORIZON_MS[f.horizon] <= 60_000;
  const thresh = short ? 54.5 : 56.5;
  const noise = NOISE_BPS[f.horizon];
  const modeDir: HorizonForecast["direction"] =
    Math.abs(f.modePrice - f.spot) / Math.max(f.spot, 1) < 0.00012 ? "flat" : f.modePrice >= f.spot ? "up" : "down";
  const medianDir: HorizonForecast["direction"] =
    Math.abs(f.p50 - f.spot) / Math.max(f.spot, 1) < 0.00012 ? "flat" : f.p50 >= f.spot ? "up" : "down";
  const skewConflict = modeDir !== "flat" && medianDir !== "flat" && modeDir !== medianDir;
  const thinEdge = Math.abs(f.expectedBps) < noise;
  const weak = f.confidence < 28;

  let action: HorizonAlert["action"] = "wait";
  if (!blocked && !sweep && !skewConflict && !thinEdge && !weak) {
    if (upProb >= thresh && modeDir !== "down" && medianDir !== "down") action = "buy";
    else if (downProb >= thresh && modeDir !== "up" && medianDir !== "up") action = "sell";
  }

  const entry = f.spot;
  const floor = Math.max(atr * 0.28, entry * 0.0011);
  let target = f.modePrice;
  let stop = action === "buy" ? Math.min(f.p10, entry - floor) : action === "sell" ? Math.max(f.p90, entry + floor) : f.p10;
  if (action === "buy" && stop >= entry) stop = entry - floor;
  if (action === "sell" && stop <= entry) stop = entry + floor;
  if (action === "wait") {
    const leanDown = f.direction === "down" || f.bullProbability < 48;
    stop = leanDown ? Math.max(f.p90, entry + floor) : Math.min(f.p10, entry - floor);
    if (Math.abs(target - entry) < floor * 0.45) {
      target = leanDown ? Math.min(f.p10, entry - floor * 1.6) : Math.max(f.p90, entry + floor * 1.6);
    }
  }
  const risk = Math.abs(entry - stop);
  const reward = Math.abs(target - entry);
  const probability = action === "buy" ? upProb : action === "sell" ? downProb : Math.max(upProb, downProb);

  const movePct = ((target - entry) / Math.max(entry, 1)) * 100;
  const label = HORIZON_LABEL[f.horizon];
  const px = compactPrice(target);
  const move = signedPct(movePct);
  let reason = `Wait through ${label}. Most possible print ${px} (${move}) is inside noise.`;
  if (blocked) reason = "Guarded: spoofed size or conflict in the book — wait.";
  else if (sweep) reason = "Liquidity sweep in play — wait for revert.";
  else if (skewConflict) reason = `Wait. Median and most-possible print disagree into ${label}.`;
  else if (action === "buy")
    reason = `Buy into ${label} expiry. Most possible print ${px} (${move}) with ${upProb.toFixed(0)}% probability.`;
  else if (action === "sell")
    reason = `Sell into ${label} expiry. Most possible print ${px} (${move}) with ${downProb.toFixed(0)}% probability.`;

  return {
    horizon: f.horizon,
    action,
    probability,
    hitProbability: f.hitProbability,
    entry,
    target,
    median: f.p50,
    stop,
    movePct,
    riskBps: entry > 0 ? (risk / entry) * 10_000 : 0,
    rewardBps: entry > 0 ? (reward / entry) * 10_000 : 0,
    rr: risk > 0 ? reward / risk : 0,
    reason,
  };
}

function modeHitProbability(p50: number, sigma: number, mode: number): number {
  const sig = Math.max(sigma, 1e-8);
  const meanLog = Math.log(Math.max(p50, 1e-9));
  const band = Math.max(sig * 0.3, 0.0012);
  const m = Math.log(Math.max(mode, 1e-9));
  return clamp((normalCdf((m + band - meanLog) / sig) - normalCdf((m - band - meanLog) / sig)) * 100, 1, 99);
}

export function buildExpiryBins(p50: number, sigma: number, mode: number, bins = 27): ExpiryBin[] {
  const sig = Math.max(sigma, 1e-8);
  const meanLog = Math.log(Math.max(p50, 1e-9));
  const lo = Math.exp(meanLog - 2.35 * sig);
  const hi = Math.exp(meanLog + 2.35 * sig);
  const out: ExpiryBin[] = [];
  let peak = 0;
  for (let i = 0; i < bins; i++) {
    const price = lo + ((hi - lo) * (i + 0.5)) / bins;
    const z = (Math.log(price) - meanLog) / sig;
    const d = Math.exp(-0.5 * z * z) / Math.max(price * sig, 1e-12);
    out.push({ price, share: d, mode: false });
    if (d > peak) peak = d;
  }
  let modeIdx = 0;
  let best = Infinity;
  for (let i = 0; i < out.length; i++) {
    const row = out[i]!;
    row.share = peak > 0 ? row.share / peak : 0;
    const dist = Math.abs(row.price - mode);
    if (dist < best) {
      best = dist;
      modeIdx = i;
    }
  }
  out[modeIdx]!.mode = true;
  return out;
}

function scoreConsensus(alerts: Record<Horizon, HorizonAlert>): HorizonConsensus {
  let buy = 0;
  let sell = 0;
  let wait = 0;
  for (const h of HORIZONS) {
    const a = alerts[h]!.action;
    if (a === "buy") buy += 1;
    else if (a === "sell") sell += 1;
    else wait += 1;
  }
  const lean: HorizonConsensus["lean"] = buy >= 6 ? "buy" : sell >= 6 ? "sell" : "mixed";
  return { buy, sell, wait, lean };
}

function pathQuantiles(paths: number[][]): { p10: number[]; p50: number[]; p90: number[] } {
  if (paths.length === 0 || !paths[0]?.length) return { p10: [], p50: [], p90: [] };
  const steps = paths[0].length;
  const p10: number[] = [];
  const p50: number[] = [];
  const p90: number[] = [];
  for (let i = 0; i < steps; i++) {
    const col = paths.map((p) => p[i] ?? p[p.length - 1]!).sort((a, b) => a - b);
    p10.push(col[Math.max(0, Math.floor(col.length * 0.1))]!);
    p50.push(col[Math.floor(col.length * 0.5)]!);
    p90.push(col[Math.min(col.length - 1, Math.floor(col.length * 0.9))]!);
  }
  return { p10, p50, p90 };
}

function pairRatio(_asset: Asset, spot: number): number {
  return spot > 0 ? 1 : 0;
}

function pairDelta(_asset: Asset, ch?: Record<Asset, number>): number {
  return ch?.XAU ?? 0;
}

export function expectedAt(spot0: number, target: number, progress: number): number {
  const p = clamp(progress, 0, 1);
  if (!(spot0 > 0) || !(target > 0)) return spot0;
  return spot0 * Math.exp(Math.log(target / spot0) * p);
}

export function driverContributions(
  horizon: Horizon,
  b: EnsembleBreakdown,
): Array<{ label: string; score: number; bps: number }> {
  const tSec = HORIZON_MS[horizon] / 1000;
  const wMicro = Math.exp(-tSec / 90);
  const wFlow = Math.exp(-tSec / 1_800);
  const wTrend = 1 - Math.exp(-tSec / 86_400);
  const wRevert = clamp(tSec / 14_400, 0, 0.55);
  return [
    { label: "Microstructure", score: b.microstructure, bps: b.microstructure * 18 * wMicro },
    { label: "Flow / whales", score: b.flow, bps: b.flow * 11 * wFlow },
    { label: "Trend", score: b.trend, bps: b.trend * 3.5 * wTrend },
    { label: "Mean revert", score: b.meanRevert, bps: b.meanRevert * 2.2 * wRevert },
  ];
}

function buildNarrative(args: {
  horizon: Horizon;
  spot: number;
  p50: number;
  modePrice: number;
  microstructure: number;
  flow: FlowWindow;
  spoofPressure: number;
  huntPenalty: number;
  absorption: { side: "buy" | "sell" } | null;
  regimeLabel: string;
  trackingBps: number | null;
  action: HorizonAlert["action"];
  probability: number;
}): string {
  const bits: string[] = [];
  const dUsd = args.modePrice - args.spot;
  const flat = Math.abs(dUsd) / Math.max(args.spot, 1) < 0.00012;
  const dir = flat ? "holding" : dUsd > 0 ? "lifting" : "fading";
  bits.push(
    `${HORIZON_LABEL[args.horizon]} ${args.action} · most possible ${compactPrice(args.modePrice)} ${dir} ${compactPrice(Math.abs(dUsd))} (${args.probability.toFixed(0)}%)`,
  );
  if (Math.abs(args.microstructure) > 0.18) {
    bits.push(args.microstructure > 0 ? "book leaning bid" : "book leaning offer");
  }
  const whale = args.flow.whaleBuy - args.flow.whaleSell;
  if (args.flow.whaleNotional > 40_000) {
    bits.push(
      whale >= 0
        ? `whales lifting ${compactPrice(Math.abs(whale))}`
        : `whales hitting ${compactPrice(Math.abs(whale))}`,
    );
  }
  if (args.flow.megaNotional > 0) bits.push("mega print on the tape");
  if (args.spoofPressure > 0.2) bits.push("fake walls discounted");
  if (args.huntPenalty > 0.15) bits.push("liquidity sweep in play");
  if (args.absorption) bits.push(`absorption on the ${args.absorption.side}`);
  if (args.trackingBps !== null && Math.abs(args.trackingBps) > 3.5) {
    bits.push(args.trackingBps > 0 ? "price running ahead of path" : "price lagging the path");
  }
  bits.push(args.regimeLabel);
  return bits.slice(0, 4).join("  ·  ");
}

function compactPrice(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs >= 1_000) return value.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return value.toFixed(2);
}

function signedPct(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

function buildPaths(spot: number, volAnn: number, mu: number, horizon: Horizon, now: number): number[][] {
  const rng = mulberry32((now / 250) | 0);
  const steps = 40;
  const tYear = Math.max(HORIZON_MS[horizon] / 1000 / SECONDS_PER_YEAR, 1 / SECONDS_PER_YEAR);
  const dt = tYear / steps;
  const sigmaStep = volAnn * Math.sqrt(dt);
  const muStep = mu / steps;
  const paths: number[][] = [];
  for (let p = 0; p < 18; p++) {
    const pts: number[] = [spot];
    let x = spot;
    for (let i = 0; i < steps; i++) {
      x = x * Math.exp(muStep - 0.5 * sigmaStep * sigmaStep + sigmaStep * boxMuller(rng));
      pts.push(x);
    }
    paths.push(pts);
  }
  return paths;
}
