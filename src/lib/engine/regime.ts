import type { Candle, MarketRegime } from "./types";
import { computeBollinger, computeEmaSeries, momentumRate } from "./indicators";
import { clamp } from "./math";

export interface RegimeResult {
  regime: MarketRegime;
  label: string;
  slope: number;
  width: number;
}

export function detectRegime(candles: readonly Candle[], volAnn: number, atr: number): RegimeResult {
  if (candles.length < 16) return { regime: "drift", label: "Warming", slope: 0, width: 0 };
  const closes = candles.map((c) => c.close);
  const ema20 = computeEmaSeries(closes, 20);
  const ema50 = computeEmaSeries(closes, 50);
  const e20 = ema20[ema20.length - 1] ?? closes[closes.length - 1]!;
  const e50 = ema50[ema50.length - 1] ?? e20;
  const bb = computeBollinger(closes, 20, 2);
  const width = bb.middle > 0 ? (bb.upper - bb.lower) / bb.middle : 0;
  const slope = e50 > 0 ? (e20 - e50) / e50 : 0;
  const last = candles[candles.length - 1]!;
  const range = last.high - last.low;
  const mom = momentumRate(closes, Math.min(12, closes.length - 1));
  const shock = (atr > 0 && range > atr * 2.2) || volAnn > 1.35;

  if (shock) return { regime: "shock", label: "Shock", slope, width };
  if (width < 0.016 && Math.abs(slope) < 0.0035) return { regime: "range", label: "Range", slope, width };
  if (Math.abs(slope) > 0.005 || Math.abs(mom) > 0.018) {
    return { regime: "trend", label: slope >= 0 ? "Uptrend" : "Downtrend", slope, width };
  }
  return { regime: "drift", label: "Drift", slope, width };
}

export function regimeMuScale(regime: MarketRegime): { trend: number; revert: number; sigma: number } {
  if (regime === "trend") return { trend: 1.35, revert: 0.55, sigma: 0.92 };
  if (regime === "range") return { trend: 0.45, revert: 1.4, sigma: 0.85 };
  if (regime === "shock") return { trend: 0.7, revert: 0.8, sigma: 1.35 };
  return { trend: 1, revert: 1, sigma: 1 };
}

export function regimeConfidenceAdj(regime: MarketRegime): number {
  return clamp(regime === "shock" ? -8 : regime === "range" ? 4 : regime === "trend" ? 3 : 0, -12, 8);
}
