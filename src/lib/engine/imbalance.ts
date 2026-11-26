import type { OrderBookLevel } from "./types";
import { clamp } from "./math";

export interface ImbalanceResult {
  bidQty: number;
  askQty: number;
  imbalance: number;
  direction: "bid" | "ask" | "neutral";
}

export interface CompositeImbalanceResult {
  score: number;
  topOfBook: number | null;
  depthWeighted: number | null;
  queue: number | null;
  orderFlow: number | null;
}

export interface OrderFlowInput {
  prevBestBid: OrderBookLevel | null;
  prevBestAsk: OrderBookLevel | null;
  currBestBid: OrderBookLevel | null;
  currBestAsk: OrderBookLevel | null;
}

export function normalizeImbalance(imbalance: number): number {
  return ((imbalance + 1) / 2) * 100;
}

function classifyDirection(imbalance: number): "bid" | "ask" | "neutral" {
  if (imbalance > 0) return "bid";
  if (imbalance < 0) return "ask";
  return "neutral";
}

export function computeLevelImbalance(
  bids: readonly OrderBookLevel[],
  asks: readonly OrderBookLevel[],
  depth?: number,
): ImbalanceResult | null {
  const bidLevels = depth !== undefined ? bids.slice(0, depth) : bids;
  const askLevels = depth !== undefined ? asks.slice(0, depth) : asks;
  if (bidLevels.length === 0 && askLevels.length === 0) return null;
  const bidQty = bidLevels.reduce((s, l) => s + l.quantity, 0);
  const askQty = askLevels.reduce((s, l) => s + l.quantity, 0);
  const total = bidQty + askQty;
  if (total === 0) return null;
  const imbalance = (bidQty - askQty) / total;
  return { bidQty, askQty, imbalance, direction: classifyDirection(imbalance) };
}

export function computeDepthWeightedImbalance(
  bids: readonly OrderBookLevel[],
  asks: readonly OrderBookLevel[],
  depth?: number,
  decay = 0.5,
): ImbalanceResult | null {
  const bidLevels = depth !== undefined ? bids.slice(0, depth) : bids;
  const askLevels = depth !== undefined ? asks.slice(0, depth) : asks;
  if (bidLevels.length === 0 && askLevels.length === 0) return null;
  const len = Math.max(bidLevels.length, askLevels.length);
  let bidWeighted = 0;
  let askWeighted = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.exp(-decay * i);
    if (i < bidLevels.length) bidWeighted += bidLevels[i]!.quantity * w;
    if (i < askLevels.length) askWeighted += askLevels[i]!.quantity * w;
  }
  const total = bidWeighted + askWeighted;
  if (total === 0) return null;
  const imbalance = (bidWeighted - askWeighted) / total;
  return { bidQty: bidWeighted, askQty: askWeighted, imbalance, direction: classifyDirection(imbalance) };
}

function computeSideOFI(
  prev: OrderBookLevel | null,
  curr: OrderBookLevel | null,
  side: "bid" | "ask",
): number {
  if (prev === null && curr === null) return 0;
  if (prev === null) return curr!.quantity;
  if (curr === null) return -prev.quantity;
  if (side === "bid") {
    if (curr.price > prev.price) return curr.quantity;
    if (curr.price < prev.price) return -prev.quantity;
    return curr.quantity - prev.quantity;
  }
  if (curr.price < prev.price) return curr.quantity;
  if (curr.price > prev.price) return -prev.quantity;
  return curr.quantity - prev.quantity;
}

export function computeOrderFlowImbalance(input: OrderFlowInput): number | null {
  const { prevBestBid, prevBestAsk, currBestBid, currBestAsk } = input;
  if (prevBestBid === null && currBestBid === null) return null;
  if (prevBestAsk === null && currBestAsk === null) return null;
  const deltaBid = computeSideOFI(prevBestBid, currBestBid, "bid");
  const deltaAsk = computeSideOFI(prevBestAsk, currBestAsk, "ask");
  const raw = deltaBid - deltaAsk;
  const normFactor =
    (prevBestBid?.quantity ?? 0) +
    (prevBestAsk?.quantity ?? 0) +
    (currBestBid?.quantity ?? 0) +
    (currBestAsk?.quantity ?? 0);
  if (normFactor === 0) return null;
  return clamp(raw / (normFactor / 2), -1, 1);
}

const COMPOSITE_WEIGHTS = {
  topOfBook: 0.35,
  depthWeighted: 0.35,
  queue: 0.15,
  orderFlow: 0.15,
} as const;

export function computeCompositeImbalance(
  bids: readonly OrderBookLevel[],
  asks: readonly OrderBookLevel[],
  depth = 10,
  orderFlowInput?: OrderFlowInput,
): CompositeImbalanceResult {
  const cleanBids = bids.filter((l) => !l.spoof);
  const cleanAsks = asks.filter((l) => !l.spoof);
  const tobRes = computeLevelImbalance(cleanBids, cleanAsks, 1);
  const topOfBook = tobRes !== null ? normalizeImbalance(tobRes.imbalance) : null;
  const dwRes = computeDepthWeightedImbalance(cleanBids, cleanAsks, depth);
  const depthWeighted = dwRes !== null ? normalizeImbalance(dwRes.imbalance) : null;
  const qRes = computeLevelImbalance(cleanBids, cleanAsks, depth);
  const queue = qRes !== null ? normalizeImbalance(qRes.imbalance) : null;
  const ofi = orderFlowInput !== undefined ? computeOrderFlowImbalance(orderFlowInput) : null;
  const orderFlow = ofi !== null ? normalizeImbalance(ofi) : null;

  let weightedSum = 0;
  let totalWeight = 0;
  if (topOfBook !== null) {
    weightedSum += topOfBook * COMPOSITE_WEIGHTS.topOfBook;
    totalWeight += COMPOSITE_WEIGHTS.topOfBook;
  }
  if (depthWeighted !== null) {
    weightedSum += depthWeighted * COMPOSITE_WEIGHTS.depthWeighted;
    totalWeight += COMPOSITE_WEIGHTS.depthWeighted;
  }
  if (queue !== null) {
    weightedSum += queue * COMPOSITE_WEIGHTS.queue;
    totalWeight += COMPOSITE_WEIGHTS.queue;
  }
  if (orderFlow !== null) {
    weightedSum += orderFlow * COMPOSITE_WEIGHTS.orderFlow;
    totalWeight += COMPOSITE_WEIGHTS.orderFlow;
  }
  const score = totalWeight > 0 ? weightedSum / totalWeight : 50;
  return { score, topOfBook, depthWeighted, queue, orderFlow };
}
