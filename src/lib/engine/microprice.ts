import type { OrderBookLevel } from "./types";

export interface MicropriceResult {
  microprice: number;
  bidPrice: number;
  askPrice: number;
  bidQty: number;
  askQty: number;
  imbalance: number;
}

export function computeMicropriceFromLevels(
  bid: OrderBookLevel,
  ask: OrderBookLevel,
): MicropriceResult | null {
  const { price: bidPrice, quantity: bidQty } = bid;
  const { price: askPrice, quantity: askQty } = ask;
  const total = bidQty + askQty;
  if (total === 0) return null;
  const microprice = (bidPrice * askQty + askPrice * bidQty) / total;
  const imbalance = (bidQty - askQty) / total;
  return { microprice, bidPrice, askPrice, bidQty, askQty, imbalance };
}

export function computeWeightedMicroprice(
  bids: readonly OrderBookLevel[],
  asks: readonly OrderBookLevel[],
  depth = 10,
  decay = 0.5,
): MicropriceResult | null {
  const cleanBids = bids.filter((l) => !l.spoof).slice(0, depth);
  const cleanAsks = asks.filter((l) => !l.spoof).slice(0, depth);
  if (cleanBids.length === 0 || cleanAsks.length === 0) return null;
  const bestBid = cleanBids[0]!;
  const bestAsk = cleanAsks[0]!;
  let bidPressure = 0;
  let askPressure = 0;
  const len = Math.max(cleanBids.length, cleanAsks.length);
  for (let i = 0; i < len; i++) {
    const w = Math.exp(-decay * i);
    if (i < cleanBids.length) bidPressure += cleanBids[i]!.quantity * w;
    if (i < cleanAsks.length) askPressure += cleanAsks[i]!.quantity * w;
  }
  const total = bidPressure + askPressure;
  if (total === 0) return null;
  const imbalance = (bidPressure - askPressure) / total;
  const microprice = bestBid.price + ((bestAsk.price - bestBid.price) * (1 + imbalance)) / 2;
  return {
    microprice,
    bidPrice: bestBid.price,
    askPrice: bestAsk.price,
    bidQty: bidPressure,
    askQty: askPressure,
    imbalance,
  };
}

export function micropriceBias(microprice: number, mid: number, spread: number): number {
  const half = spread / 2;
  if (!Number.isFinite(half) || half <= 0) return 50;
  return Math.max(0, Math.min(100, 50 + ((microprice - mid) / half) * 50));
}
