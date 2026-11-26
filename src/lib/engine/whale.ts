import type { AbsorptionEvent, Asset, FlowWindow, MarketTrade, TradeSide } from "./types";

const RETAIL_USD = 1_500;
const WHALE_USD = 8_000;
const MEGA_USD = 25_000;

export function classifyCohort(notional: number): MarketTrade["cohort"] {
  if (notional >= MEGA_USD) return "mega";
  if (notional >= WHALE_USD) return "whale";
  if (notional >= RETAIL_USD) return "mid";
  return "retail";
}

export function emptyFlow(): FlowWindow {
  return {
    buyNotional: 0,
    sellNotional: 0,
    retailNotional: 0,
    midNotional: 0,
    whaleNotional: 0,
    megaNotional: 0,
    whaleBuy: 0,
    whaleSell: 0,
    retailBuy: 0,
    retailSell: 0,
    deskBuy: 0,
    deskSell: 0,
    tradeCount: 0,
    buyRatio: 0.5,
    cvd: 0,
  };
}

export function accumulateFlow(trades: readonly MarketTrade[], windowMs: number, now: number): FlowWindow {
  const flow = emptyFlow();
  const cutoff = now - windowMs;
  for (const t of trades) {
    if (t.receivedAt < cutoff) continue;
    flow.tradeCount += 1;
    if (t.side === "buy") {
      flow.buyNotional += t.notional;
      flow.cvd += t.notional;
    } else {
      flow.sellNotional += t.notional;
      flow.cvd -= t.notional;
    }
    if (t.cohort === "retail") {
      flow.retailNotional += t.notional;
      if (t.side === "buy") flow.retailBuy += t.notional;
      else flow.retailSell += t.notional;
    } else if (t.cohort === "mid") {
      flow.midNotional += t.notional;
      if (t.side === "buy") flow.deskBuy += t.notional;
      else flow.deskSell += t.notional;
    } else if (t.cohort === "mega") {
      flow.megaNotional += t.notional;
      flow.whaleNotional += t.notional;
      if (t.side === "buy") flow.whaleBuy += t.notional;
      else flow.whaleSell += t.notional;
    } else {
      flow.whaleNotional += t.notional;
      if (t.side === "buy") flow.whaleBuy += t.notional;
      else flow.whaleSell += t.notional;
    }
  }
  const total = flow.buyNotional + flow.sellNotional;
  flow.buyRatio = total > 0 ? flow.buyNotional / total : 0.5;
  return flow;
}

export function detectAbsorption(trades: readonly MarketTrade[], now: number): AbsorptionEvent | null {
  const window = trades.filter((t) => now - t.receivedAt < 8_000);
  const large = window.filter((t) => t.cohort === "whale" || t.cohort === "mega");
  if (large.length < 2) return null;
  const notional = large.reduce((s, t) => s + t.notional, 0);
  if (notional < 220_000) return null;
  const oldest = large[large.length - 1]!;
  const newest = large[0]!;
  if (oldest.price <= 0) return null;
  const bps = (Math.abs(newest.price - oldest.price) / oldest.price) * 10_000;
  if (bps > 5) return null;
  const buy = large.filter((t) => t.side === "buy").reduce((s, t) => s + t.notional, 0);
  const side: TradeSide = buy >= notional / 2 ? "buy" : "sell";
  return { side, notional, bps, at: now };
}

export function inferSideFromTick(prev: number, next: number, fallback: TradeSide = "buy"): TradeSide {
  if (next > prev) return "buy";
  if (next < prev) return "sell";
  return fallback;
}

export function typicalSize(_asset: Asset, cohort: MarketTrade["cohort"]): number {
  if (cohort === "mega") return 8;
  if (cohort === "whale") return 2.5;
  if (cohort === "mid") return 0.4;
  return 0.02;
}
