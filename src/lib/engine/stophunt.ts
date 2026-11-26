import type { Asset, Candle, MarketTrade, StopHuntEvent } from "./types";

export class StopHuntDetector {
  events: StopHuntEvent[] = [];
  private seq = 0;
  private pending: { kind: "high" | "low"; swept: number; at: number; extreme: number } | null = null;

  observe(asset: Asset, candles: readonly Candle[], trades: readonly MarketTrade[], now: number) {
    if (candles.length < 12) return;
    const lookback = candles.slice(-48, -1);
    let swingHigh = -Infinity;
    let swingLow = Infinity;
    for (const c of lookback) {
      if (c.high > swingHigh) swingHigh = c.high;
      if (c.low < swingLow) swingLow = c.low;
    }
    const last = candles[candles.length - 1]!;
    const lastTrades = trades.filter((t) => now - t.receivedAt < 6_000);
    const price = last.close;

    if (!this.pending) {
      if (last.high > swingHigh * 1.0004 && last.close < swingHigh) {
        this.pending = { kind: "high", swept: swingHigh, at: now, extreme: last.high };
      } else if (last.low < swingLow * 0.9996 && last.close > swingLow) {
        this.pending = { kind: "low", swept: swingLow, at: now, extreme: last.low };
      }
      return;
    }

    const age = now - this.pending.at;
    if (age > 12_000) {
      this.pending = null;
      return;
    }

    const sellVol = lastTrades.filter((t) => t.side === "sell").reduce((s, t) => s + t.notional, 0);
    const buyVol = lastTrades.filter((t) => t.side === "buy").reduce((s, t) => s + t.notional, 0);
    const confirmed =
      this.pending.kind === "high"
        ? price < this.pending.swept && sellVol > buyVol * 1.15
        : price > this.pending.swept && buyVol > sellVol * 1.15;

    if (confirmed) {
      const excursion =
        this.pending.kind === "high"
          ? ((this.pending.extreme - this.pending.swept) / this.pending.swept) * 10_000
          : ((this.pending.swept - this.pending.extreme) / this.pending.swept) * 10_000;
      this.events.unshift({
        id: `sh-${++this.seq}`,
        asset,
        kind: this.pending.kind,
        sweptPrice: this.pending.swept,
        revertPrice: price,
        excursionBps: excursion,
        at: now,
        confirmed: true,
      });
      if (this.events.length > 24) this.events.pop();
      this.pending = null;
    }
  }

  active(now: number): StopHuntEvent | null {
    const last = this.events[0];
    if (!last) return null;
    if (now - last.at > 25_000) return null;
    return last;
  }

  penalty(now: number): number {
    return this.active(now) ? 0.35 : 0;
  }
}
