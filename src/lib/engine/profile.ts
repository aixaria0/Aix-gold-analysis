import type { Candle, VolumeBin } from "./types";

export function computeVolumeProfile(candles: readonly Candle[], bins = 20): VolumeBin[] {
  if (candles.length < 4) return [];
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of candles) {
    if (c.low < lo) lo = c.low;
    if (c.high > hi) hi = c.high;
  }
  if (!(hi > lo)) return [];
  const step = (hi - lo) / bins;
  const vols = new Array<number>(bins).fill(0);
  for (const c of candles) {
    const typical = (c.high + c.low + c.close) / 3;
    let i = Math.floor((typical - lo) / step);
    if (i >= bins) i = bins - 1;
    if (i < 0) i = 0;
    vols[i] += c.volume || 0;
  }
  const peak = Math.max(...vols, 1e-9);
  const poc = vols.indexOf(Math.max(...vols));
  return vols.map((volume, i) => ({
    price: lo + (i + 0.5) * step,
    volume,
    share: volume / peak,
    poc: i === poc,
  }));
}
