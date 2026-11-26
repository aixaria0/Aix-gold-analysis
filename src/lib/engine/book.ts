import type { AggregatedBook, Asset, ExchangeId, OrderBookLevel } from "./types";

export class VenueBook {
  bids = new Map<number, number>();
  asks = new Map<number, number>();
  updatedAt = 0;

  applySnapshot(bids: Array<[number, number]>, asks: Array<[number, number]>, at: number) {
    this.bids.clear();
    this.asks.clear();
    for (const [p, q] of bids) {
      if (q > 0) this.bids.set(p, q);
    }
    for (const [p, q] of asks) {
      if (q > 0) this.asks.set(p, q);
    }
    this.updatedAt = at;
  }

  applyDelta(side: "bid" | "ask", price: number, qty: number, at: number) {
    const map = side === "bid" ? this.bids : this.asks;
    if (qty <= 0) map.delete(price);
    else map.set(price, qty);
    this.updatedAt = at;
  }

  levels(side: "bid" | "ask", depth = 24): OrderBookLevel[] {
    const map = side === "bid" ? this.bids : this.asks;
    const prices = Array.from(map.keys());
    prices.sort((a, b) => (side === "bid" ? b - a : a - b));
    return prices.slice(0, depth).map((price) => ({ price, quantity: map.get(price)! }));
  }
}

export function aggregateBooks(
  books: Map<ExchangeId, VenueBook>,
  depth = 18,
  tick = 0.5,
): AggregatedBook {
  const now = Date.now();
  const live: Array<{ book: VenueBook; mid: number }> = [];
  for (const book of books.values()) {
    if (now - book.updatedAt > 8_000) continue;
    let bestBid = -Infinity;
    let bestAsk = Infinity;
    for (const p of book.bids.keys()) if (p > bestBid) bestBid = p;
    for (const p of book.asks.keys()) if (p < bestAsk) bestAsk = p;
    if (!Number.isFinite(bestBid) || !Number.isFinite(bestAsk)) continue;
    if (bestAsk < bestBid * 0.985) continue;
    live.push({ book, mid: (bestBid + bestAsk) / 2 });
  }
  live.sort((a, b) => a.mid - b.mid);
  const globalMid = live.length ? live[Math.floor(live.length / 2)]!.mid : null;

  const bidBuckets = new Map<number, number>();
  const askBuckets = new Map<number, number>();
  for (const { book, mid } of live) {
    const shift = globalMid ? globalMid - mid : 0;
    for (const [p, q] of book.bids) {
      const aligned = p + shift;
      if (globalMid !== null && aligned >= globalMid) continue;
      const key = Math.round(aligned / tick) * tick;
      if (globalMid !== null && key >= globalMid) continue;
      bidBuckets.set(key, (bidBuckets.get(key) ?? 0) + q);
    }
    for (const [p, q] of book.asks) {
      const aligned = p + shift;
      if (globalMid !== null && aligned <= globalMid) continue;
      const key = Math.round(aligned / tick) * tick;
      if (globalMid !== null && key <= globalMid) continue;
      askBuckets.set(key, (askBuckets.get(key) ?? 0) + q);
    }
  }
  const bids: OrderBookLevel[] = Array.from(bidBuckets.entries())
    .map(([price, quantity]) => ({ price, quantity }))
    .sort((a, b) => b.price - a.price)
    .slice(0, depth);
  const asks: OrderBookLevel[] = Array.from(askBuckets.entries())
    .map(([price, quantity]) => ({ price, quantity }))
    .sort((a, b) => a.price - b.price)
    .slice(0, depth);

  const bestBid = bids[0]?.price ?? null;
  const bestAsk = asks[0]?.price ?? null;
  const mid = bestBid !== null && bestAsk !== null ? (bestBid + bestAsk) / 2 : globalMid;
  const spread = bestBid !== null && bestAsk !== null ? Math.max(0, bestAsk - bestBid) : null;
  const spreadBps = spread !== null && mid ? (spread / mid) * 10_000 : null;
  return { bids, asks, bestBid, bestAsk, mid, spread, spreadBps };
}

export function bookTick(_asset: Asset, price: number): number {
  return price > 1000 ? 0.1 : 0.01;
}
