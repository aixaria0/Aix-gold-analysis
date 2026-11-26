import type { ExchangeId, ExchangeQuote, VenueLead } from "./types";
import { liveQuotes } from "./spot";

const prev = new Map<ExchangeId, { t: number; p: number }>();

export function detectLead(quotes: readonly ExchangeQuote[], now: number, mid: number): VenueLead | null {
  const live = liveQuotes(quotes, now, 8_000);
  if (live.length < 2 || !(mid > 0)) return null;
  let leader: ExchangeQuote | null = null;
  let best = 0;
  let same = 0;
  for (const q of live) {
    const last = prev.get(q.exchangeId);
    const impulse = last && last.p > 0 ? ((q.price - last.p) / last.p) * 10_000 : 0;
    const age = last ? q.receivedAt - last.t : 0;
    const score = Math.abs(impulse) * (age > 0 && age < 4_000 ? 1.4 : 1);
    if (score > best) {
      best = score;
      leader = q;
    }
    prev.set(q.exchangeId, { t: q.receivedAt, p: q.price });
  }
  if (!leader) return null;
  const last = prev.get(leader.exchangeId);
  const impulseBps = last && last.p > 0 ? ((leader.price - last.p) / last.p) * 10_000 : 0;
  for (const q of live) {
    const row = prev.get(q.exchangeId);
    const imp = row && row.p > 0 ? ((q.price - row.p) / row.p) * 10_000 : 0;
    if (impulseBps === 0 || Math.sign(imp) === Math.sign(impulseBps) || Math.abs(imp) < 0.1) same += 1;
  }
  return {
    exchangeId: leader.exchangeId,
    impulseBps,
    consensus: same / live.length,
    lagMs: Math.max(0, now - leader.receivedAt),
  };
}

export function cohortLean(flow: {
  retailBuy: number;
  retailSell: number;
  deskBuy: number;
  deskSell: number;
  whaleBuy: number;
  whaleSell: number;
}): { retail: number; whale: number; desk: number } {
  const r = flow.retailBuy + flow.retailSell;
  const d = flow.deskBuy + flow.deskSell;
  const w = flow.whaleBuy + flow.whaleSell;
  return {
    retail: r > 0 ? (flow.retailBuy - flow.retailSell) / r : 0,
    desk: d > 0 ? (flow.deskBuy - flow.deskSell) / d : 0,
    whale: w > 0 ? (flow.whaleBuy - flow.whaleSell) / w : 0,
  };
}
