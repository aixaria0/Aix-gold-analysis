import type { Asset, BookSide, ExchangeId, OrderBookLevel, SpoofEvent } from "./types";

interface TrackedLevel {
  key: string;
  exchangeId: ExchangeId;
  side: BookSide;
  price: number;
  qty: number;
  maxQty: number;
  firstSeen: number;
  lastSeen: number;
  lastDropAt: number;
}

export class SpoofDetector {
  private tracks = new Map<string, TrackedLevel>();
  events: SpoofEvent[] = [];
  private seq = 0;

  observe(
    exchangeId: ExchangeId,
    asset: Asset,
    bids: readonly OrderBookLevel[],
    asks: readonly OrderBookLevel[],
    now: number,
    whaleNotional: number,
  ): OrderBookLevel[] {
    const live = new Set<string>();
    const mark = (side: BookSide, levels: readonly OrderBookLevel[]) => {
      for (const level of levels) {
        const notional = level.price * level.quantity;
        if (notional < whaleNotional * 0.35) continue;
        const key = `${exchangeId}:${side}:${level.price}`;
        live.add(key);
        const prev = this.tracks.get(key);
        if (!prev) {
          this.tracks.set(key, {
            key,
            exchangeId,
            side,
            price: level.price,
            qty: level.quantity,
            maxQty: level.quantity,
            firstSeen: now,
            lastSeen: now,
            lastDropAt: 0,
          });
          continue;
        }
        if (level.quantity > prev.maxQty) prev.maxQty = level.quantity;
        const drop = prev.qty > 0 ? (prev.qty - level.quantity) / prev.qty : 0;
        const age = now - prev.firstSeen;
        if (drop > 0.62 && age < 2_400 && now - prev.lastDropAt > 400) {
          prev.lastDropAt = now;
          const ev: SpoofEvent = {
            id: `sp-${++this.seq}`,
            exchangeId,
            asset,
            side,
            price: level.price,
            quantity: prev.qty,
            dropPct: drop * 100,
            ageMs: age,
            at: now,
          };
          this.events.unshift(ev);
          if (this.events.length > 40) this.events.pop();
        }
        prev.qty = level.quantity;
        prev.lastSeen = now;
      }
    };
    mark("bid", bids);
    mark("ask", asks);

    for (const [key, track] of this.tracks) {
      if (!live.has(key) && now - track.lastSeen > 3_000) this.tracks.delete(key);
    }

    const spoofed = new Set(
      this.events.filter((e) => now - e.at < 8_000).map((e) => `${e.side}:${e.price}`),
    );
    const taggedBids = bids.map((l) =>
      spoofed.has(`bid:${l.price}`) ? { ...l, spoof: true, spoofScore: 0.9 } : l,
    );
    const taggedAsks = asks.map((l) =>
      spoofed.has(`ask:${l.price}`) ? { ...l, spoof: true, spoofScore: 0.9 } : l,
    );
    return [...taggedBids, ...taggedAsks];
  }

  recent(now: number, windowMs = 20_000): SpoofEvent[] {
    return this.events.filter((e) => now - e.at <= windowMs);
  }

  pressure(now: number): number {
    const recent = this.recent(now, 12_000);
    if (recent.length === 0) return 0;
    return Math.min(1, recent.length / 8);
  }
}
