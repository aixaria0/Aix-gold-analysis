import { medianPrice } from "@/lib/engine/spot";
import type { ExchangeId, Ticker24h } from "@/lib/engine/types";
import { fetchMarketJson } from "./request";
import type { SnapshotQuote } from "./snapshot";

export type ForexPack = {
  quotes: SnapshotQuote[];
  ticker: Ticker24h | null;
};

function sane(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 500 && value <= 20_000
    ? value
    : null;
}

function makeQuote(
  exchangeId: ExchangeId,
  price: number | null,
  rawBid: number | null = null,
  rawAsk: number | null = null,
): SnapshotQuote | null {
  const bid = sane(rawBid);
  const ask = sane(rawAsk);
  const midpoint = bid && ask && ask >= bid ? (bid + ask) / 2 : null;
  const last = sane(price) ?? midpoint;
  return last === null ? null : { exchangeId, asset: "XAU", price: last, bid, ask };
}

function goldApi(raw: unknown): SnapshotQuote | null {
  const row = raw as { price?: number } | null;
  return makeQuote("goldapi", row?.price ?? null);
}

function bullion(raw: unknown) {
  const report = raw as {
    metals?: Array<{
      symbol?: string;
      bid?: number;
      ask?: number;
      open?: number;
      changeToday?: { percent?: number };
    }>;
  } | null;
  const metal = Array.isArray(report?.metals)
    ? report.metals.find((row) => row?.symbol === "XAU")
    : undefined;
  return {
    quote: makeQuote("bullion", null, metal?.bid, metal?.ask),
    open: sane(metal?.open),
    changePct: Number.isFinite(metal?.changeToday?.percent) ? metal?.changeToday?.percent : undefined,
  };
}

function broker(raw: unknown): SnapshotQuote | null {
  const row = raw as {
    bid?: number;
    ask?: number;
    mid?: number;
    stale?: boolean;
    quoteAgeSeconds?: number;
  } | null;
  if (!row || row.stale || (row.quoteAgeSeconds ?? 0) > 180) return null;
  return makeQuote("mt5", row.mid ?? null, row.bid, row.ask);
}

export async function fetchForexGold(): Promise<ForexPack> {
  const [goldRaw, bullionRaw, brokerRaw] = await Promise.all([
    fetchMarketJson("https://api.gold-api.com/price/XAU", 3500),
    fetchMarketJson("https://standardbullion.com/spot-prices.json", 3500),
    fetchMarketJson("https://biquote.io/api/XAUUSD", 3500),
  ]);

  const dealer = bullion(bullionRaw);
  const quotes = [goldApi(goldRaw), dealer.quote, broker(brokerRaw)].filter(
    (quote): quote is SnapshotQuote => quote !== null,
  );
  if (!quotes.length) return { quotes, ticker: null };

  const last = medianPrice(quotes.map((quote) => quote.price));
  const changePct = dealer.changePct ?? (dealer.open ? ((last - dealer.open) / dealer.open) * 100 : 0);
  return { quotes, ticker: { last, changePct, high: last, low: last, volume: 0 } };
}
