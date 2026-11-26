import type { ExchangeId, ExchangeQuote, VenueSpread } from "./types";
export function medianPrice(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const s = values.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function liveQuotes(quotes: readonly ExchangeQuote[], now: number, windowMs = 15_000): ExchangeQuote[] {
  return quotes.filter((q) => q.price > 0 && now - q.receivedAt < windowMs);
}

/** Use the median of recent observations within the supported gold price range. */
export function medianSpot(quotes: readonly ExchangeQuote[], fallback: number, now: number): number {
  const prices = liveQuotes(quotes, now)
    .map((quote) => quote.price)
    .filter((price) => price > 500 && price < 20_000);
  return prices.length ? medianPrice(prices) : fallback;
}

export function venueSpreads(quotes: readonly ExchangeQuote[], now: number): {
  mid: number;
  maxBps: number;
  rows: VenueSpread[];
} {
  const live = liveQuotes(quotes, now);
  if (live.length === 0) return { mid: 0, maxBps: 0, rows: [] };
  const mid = medianSpot(live, 0, now) || medianPrice(live.map((q) => q.price));
  const rows: VenueSpread[] = live.map((q) => ({
    exchangeId: q.exchangeId,
    price: q.price,
    bps: mid > 0 ? ((q.price - mid) / mid) * 10_000 : 0,
    latencyMs: q.latencyMs,
  }));
  const maxBps = rows.reduce((m, r) => Math.max(m, Math.abs(r.bps)), 0);
  return { mid, maxBps, rows };
}

export function countLiveVenues(quotes: Record<ExchangeId, ExchangeQuote>, now = Date.now()): number {
  return liveQuotes(Object.values(quotes), now).length;
}
