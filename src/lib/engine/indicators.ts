import type { Candle } from "./types";
import { ema as emaStep } from "./math";

export function closes(candles: readonly Candle[]): number[] {
  return candles.map((c) => c.close);
}

export function computeEmaSeries(values: readonly number[], period: number): number[] {
  if (values.length === 0) return [];
  const out: number[] = [];
  let prev = values[0]!;
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[0]! : emaStep(prev, values[i]!, period);
    out.push(prev);
  }
  return out;
}

export function computeRsi(values: readonly number[], period = 14): number {
  if (values.length < period + 1) return 50;
  let gain = 0;
  let loss = 0;
  for (let i = values.length - period; i < values.length; i++) {
    const d = values[i]! - values[i - 1]!;
    if (d >= 0) gain += d;
    else loss -= d;
  }
  const avgGain = gain / period;
  const avgLoss = loss / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function computeMacd(values: readonly number[]): {
  macd: number;
  signal: number;
  histogram: number;
} {
  if (values.length < 26) return { macd: 0, signal: 0, histogram: 0 };
  const ema12 = computeEmaSeries(values, 12);
  const ema26 = computeEmaSeries(values, 26);
  const macdSeries: number[] = [];
  for (let i = 0; i < values.length; i++) {
    macdSeries.push(ema12[i]! - ema26[i]!);
  }
  const signalSeries = computeEmaSeries(macdSeries, 9);
  const macd = macdSeries[macdSeries.length - 1]!;
  const signal = signalSeries[signalSeries.length - 1]!;
  return { macd, signal, histogram: macd - signal };
}

export function computeBollinger(
  values: readonly number[],
  period = 20,
  k = 2,
): { upper: number; middle: number; lower: number } {
  if (values.length < 2) {
    const v = values[values.length - 1] ?? 0;
    return { upper: v, middle: v, lower: v };
  }
  const slice = values.slice(-period);
  const middle = slice.reduce((s, x) => s + x, 0) / slice.length;
  const variance = slice.reduce((s, x) => s + (x - middle) ** 2, 0) / slice.length;
  const sd = Math.sqrt(variance);
  return { upper: middle + k * sd, middle, lower: middle - k * sd };
}

export function computeAtr(candles: readonly Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const n = Math.min(period, candles.length - 1);
  let sum = 0;
  for (let i = candles.length - n; i < candles.length; i++) {
    const c = candles[i]!;
    const prev = candles[i - 1]!;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close));
    sum += tr;
  }
  return sum / n;
}

export function realizedVol(values: readonly number[], periodsPerYear: number): number {
  if (values.length < 3) return 0.6;
  const rets: number[] = [];
  for (let i = 1; i < values.length; i++) {
    const a = values[i - 1]!;
    const b = values[i]!;
    if (a > 0 && b > 0) rets.push(Math.log(b / a));
  }
  if (rets.length < 2) return 0.6;
  const m = rets.reduce((s, x) => s + x, 0) / rets.length;
  let v = 0;
  for (const r of rets) v += (r - m) ** 2;
  const sd = Math.sqrt(v / (rets.length - 1));
  return Math.max(0.15, Math.min(2.5, sd * Math.sqrt(periodsPerYear)));
}

export function computeVwap(candles: readonly Candle[]): number {
  let pv = 0;
  let vol = 0;
  const slice = candles.slice(-96);
  for (const c of slice) {
    const typical = (c.high + c.low + c.close) / 3;
    pv += typical * c.volume;
    vol += c.volume;
  }
  return vol > 0 ? pv / vol : (slice[slice.length - 1]?.close ?? 0);
}

export function momentumRate(values: readonly number[], lookback: number): number {
  if (values.length <= lookback) return 0;
  const now = values[values.length - 1]!;
  const then = values[values.length - 1 - lookback]!;
  if (then <= 0) return 0;
  return now / then - 1;
}
