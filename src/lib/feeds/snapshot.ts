import type { Asset, ExchangeId, Ticker24h, TradeSide } from "@/lib/engine/types";
import { loadTicker } from "./klines";
import { fetchMarketJson } from "./request";
import { XAU_SYMBOL } from "./symbols";

export type SnapshotQuote = {
  exchangeId: ExchangeId;
  asset: Asset;
  price: number;
  bid: number | null;
  ask: number | null;
};

export type SnapshotBook = {
  exchangeId: ExchangeId;
  asset: Asset;
  bids: Array<[number, number]>;
  asks: Array<[number, number]>;
};

export type SnapshotTrade = {
  exchangeId: ExchangeId;
  asset: Asset;
  side: TradeSide;
  price: number;
  quantity: number;
  ts: number;
};

export type LiveSnapshot = {
  quotes: SnapshotQuote[];
  books: SnapshotBook[];
  trades: SnapshotTrade[];
  tickers: Record<Asset, Ticker24h | null>;
};

function getSnapshotJson(url: string) {
  return fetchMarketJson(url, 2200);
}

function n(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const x = Number(v);
    if (Number.isFinite(x) && x > 0) return x;
  }
  return null;
}

function levels(rows: unknown, cap = 20): Array<[number, number]> {
  if (!Array.isArray(rows)) return [];
  const out: Array<[number, number]> = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const p = n(row[0]);
    const q = n(row[1]);
    if (p && q) out.push([p, q]);
    if (out.length >= cap) break;
  }
  return out;
}

function quote(
  exchangeId: ExchangeId,
  asset: Asset,
  price: number | null,
  bid: number | null,
  ask: number | null,
): SnapshotQuote | null {
  const px = price ?? (bid && ask ? (bid + ask) / 2 : bid ?? ask);
  if (!px) return null;
  return { exchangeId, asset, price: px, bid, ask };
}

type VenueSlice = { quotes: SnapshotQuote[]; books: SnapshotBook[]; trades: SnapshotTrade[] };

async function coinbase(asset: Asset): Promise<VenueSlice> {
  const p = XAU_SYMBOL.coinbase;
  const [ticker, book, tradesRaw] = await Promise.all([
    getSnapshotJson(`https://api.exchange.coinbase.com/products/${p}/ticker`),
    getSnapshotJson(`https://api.exchange.coinbase.com/products/${p}/book?level=2`),
    getSnapshotJson(`https://api.exchange.coinbase.com/products/${p}/trades?limit=24`),
  ]);
  const quotes: SnapshotQuote[] = [];
  const books: SnapshotBook[] = [];
  const trades: SnapshotTrade[] = [];
  const t = ticker as { price?: string; bid?: string; ask?: string } | null;
  const q = quote("coinbase", asset, n(t?.price), n(t?.bid), n(t?.ask));
  if (q) quotes.push(q);
  const b = book as { bids?: unknown; asks?: unknown } | null;
  if (b) books.push({ exchangeId: "coinbase", asset, bids: levels(b.bids), asks: levels(b.asks) });
  if (Array.isArray(tradesRaw)) {
    for (const row of tradesRaw.slice(0, 16)) {
      const r = row as { price?: string; size?: string; side?: string; time?: string };
      const price = n(r.price);
      const qty = n(r.size);
      if (!price || !qty) continue;
      trades.push({
        exchangeId: "coinbase",
        asset,
        side: r.side === "sell" ? "sell" : "buy",
        price,
        quantity: qty,
        ts: r.time ? Date.parse(r.time) || Date.now() : Date.now(),
      });
    }
  }
  return { quotes, books, trades };
}

async function kraken(asset: Asset): Promise<VenueSlice> {
  const pair = XAU_SYMBOL.kraken;
  const [ticker, depth, tradesRaw] = await Promise.all([
    getSnapshotJson(`https://api.kraken.com/0/public/Ticker?pair=${pair}`),
    getSnapshotJson(`https://api.kraken.com/0/public/Depth?pair=${pair}&count=20`),
    getSnapshotJson(`https://api.kraken.com/0/public/Trades?pair=${pair}`),
  ]);
  const quotes: SnapshotQuote[] = [];
  const books: SnapshotBook[] = [];
  const trades: SnapshotTrade[] = [];
  const tjson = ticker as { result?: Record<string, { c?: string[]; b?: string[]; a?: string[] }> } | null;
  const trow = tjson?.result ? Object.values(tjson.result)[0] : undefined;
  if (trow) {
    const q = quote("kraken", asset, n(trow.c?.[0]), n(trow.b?.[0]), n(trow.a?.[0]));
    if (q) quotes.push(q);
  }
  const djson = depth as { result?: Record<string, { bids?: unknown; asks?: unknown }> } | null;
  const drow = djson?.result ? Object.values(djson.result)[0] : undefined;
  if (drow) books.push({ exchangeId: "kraken", asset, bids: levels(drow.bids), asks: levels(drow.asks) });
  const trjson = tradesRaw as { result?: Record<string, unknown> } | null;
  const series = trjson?.result
    ? (Object.values(trjson.result).find((v) => Array.isArray(v)) as Array<[string, string, number, string]> | undefined)
    : undefined;
  if (series) {
    for (const row of series.slice(-16)) {
      const price = n(row[0]);
      const qty = n(row[1]);
      if (!price || !qty) continue;
      trades.push({
        exchangeId: "kraken",
        asset,
        side: row[3] === "s" ? "sell" : "buy",
        price,
        quantity: qty,
        ts: Math.round(Number(row[2]) * 1000) || Date.now(),
      });
    }
  }
  return { quotes, books, trades };
}

async function okx(asset: Asset): Promise<VenueSlice> {
  const inst = XAU_SYMBOL.okx;
  const [ticker, book, tradesRaw] = await Promise.all([
    getSnapshotJson(`https://www.okx.com/api/v5/market/ticker?instId=${inst}`),
    getSnapshotJson(`https://www.okx.com/api/v5/market/books?instId=${inst}&sz=20`),
    getSnapshotJson(`https://www.okx.com/api/v5/market/trades?instId=${inst}&limit=16`),
  ]);
  const quotes: SnapshotQuote[] = [];
  const books: SnapshotBook[] = [];
  const trades: SnapshotTrade[] = [];
  const t = (ticker as { data?: Array<{ last?: string; bidPx?: string; askPx?: string }> } | null)?.data?.[0];
  if (t) {
    const q = quote("okx", asset, n(t.last), n(t.bidPx), n(t.askPx));
    if (q) quotes.push(q);
  }
  const b = (book as { data?: Array<{ bids?: unknown; asks?: unknown }> } | null)?.data?.[0];
  if (b) books.push({ exchangeId: "okx", asset, bids: levels(b.bids), asks: levels(b.asks) });
  const rows = (tradesRaw as { data?: Array<{ px?: string; sz?: string; side?: string; ts?: string }> } | null)?.data;
  if (rows) {
    for (const r of rows) {
      const price = n(r.px);
      const qty = n(r.sz);
      if (!price || !qty) continue;
      trades.push({
        exchangeId: "okx",
        asset,
        side: r.side === "sell" ? "sell" : "buy",
        price,
        quantity: qty,
        ts: Number(r.ts) || Date.now(),
      });
    }
  }
  return { quotes, books, trades };
}

async function bitfinex(asset: Asset): Promise<VenueSlice> {
  const sym = XAU_SYMBOL.bitfinex;
  const [ticker, book, tradesRaw] = await Promise.all([
    getSnapshotJson(`https://api-pub.bitfinex.com/v2/ticker/${sym}`),
    getSnapshotJson(`https://api-pub.bitfinex.com/v2/book/${sym}/P0`),
    getSnapshotJson(`https://api-pub.bitfinex.com/v2/trades/${sym}/hist?limit=16`),
  ]);
  const quotes: SnapshotQuote[] = [];
  const books: SnapshotBook[] = [];
  const trades: SnapshotTrade[] = [];
  if (Array.isArray(ticker) && ticker.length >= 7) {
    const q = quote("bitfinex", asset, n(ticker[6]), n(ticker[0]), n(ticker[2]));
    if (q) quotes.push(q);
  }
  if (Array.isArray(book)) {
    const bids: Array<[number, number]> = [];
    const asks: Array<[number, number]> = [];
    for (const row of book) {
      if (!Array.isArray(row) || row.length < 3) continue;
      const price = n(row[0]);
      const amount = typeof row[2] === "number" ? row[2] : Number(row[2]);
      if (!price || !Number.isFinite(amount) || amount === 0) continue;
      if (amount > 0) bids.push([price, amount]);
      else asks.push([price, Math.abs(amount)]);
    }
    books.push({ exchangeId: "bitfinex", asset, bids: bids.slice(0, 20), asks: asks.slice(0, 20) });
  }
  if (Array.isArray(tradesRaw)) {
    for (const row of tradesRaw) {
      if (!Array.isArray(row) || row.length < 4) continue;
      const qty = typeof row[2] === "number" ? row[2] : Number(row[2]);
      const price = n(row[3]);
      if (!price || !Number.isFinite(qty) || qty === 0) continue;
      trades.push({
        exchangeId: "bitfinex",
        asset,
        side: qty > 0 ? "buy" : "sell",
        price,
        quantity: Math.abs(qty),
        ts: Number(row[1]) || Date.now(),
      });
    }
  }
  return { quotes, books, trades };
}

async function bitstamp(asset: Asset): Promise<VenueSlice> {
  const p = XAU_SYMBOL.bitstamp;
  const [ticker, book, tradesRaw] = await Promise.all([
    getSnapshotJson(`https://www.bitstamp.net/api/v2/ticker/${p}`),
    getSnapshotJson(`https://www.bitstamp.net/api/v2/order_book/${p}`),
    getSnapshotJson(`https://www.bitstamp.net/api/v2/transactions/${p}/?time=minute`),
  ]);
  const quotes: SnapshotQuote[] = [];
  const books: SnapshotBook[] = [];
  const trades: SnapshotTrade[] = [];
  const t = ticker as { last?: string; bid?: string; ask?: string } | null;
  const q = quote("bitstamp", asset, n(t?.last), n(t?.bid), n(t?.ask));
  if (q) quotes.push(q);
  const b = book as { bids?: unknown; asks?: unknown } | null;
  if (b) books.push({ exchangeId: "bitstamp", asset, bids: levels(b.bids), asks: levels(b.asks) });
  if (Array.isArray(tradesRaw)) {
    for (const row of tradesRaw.slice(0, 16)) {
      const r = row as { price?: string; amount?: string; type?: string; date?: string };
      const price = n(r.price);
      const qty = n(r.amount);
      if (!price || !qty) continue;
      trades.push({
        exchangeId: "bitstamp",
        asset,
        side: r.type === "1" ? "sell" : "buy",
        price,
        quantity: qty,
        ts: r.date ? Number(r.date) * 1000 : Date.now(),
      });
    }
  }
  return { quotes, books, trades };
}

async function gemini(asset: Asset): Promise<VenueSlice> {
  const p = XAU_SYMBOL.gemini;
  const [ticker, book, tradesRaw] = await Promise.all([
    getSnapshotJson(`https://api.gemini.com/v1/pubticker/${p}`),
    getSnapshotJson(`https://api.gemini.com/v1/book/${p}?limit_bids=20&limit_asks=20`),
    getSnapshotJson(`https://api.gemini.com/v1/trades/${p}?limit_trades=16`),
  ]);
  const quotes: SnapshotQuote[] = [];
  const books: SnapshotBook[] = [];
  const trades: SnapshotTrade[] = [];
  const t = ticker as { last?: string; bid?: string; ask?: string } | null;
  const q = quote("gemini", asset, n(t?.last), n(t?.bid), n(t?.ask));
  if (q) quotes.push(q);
  const b = book as { bids?: Array<{ price: string; amount: string }>; asks?: Array<{ price: string; amount: string }> } | null;
  if (b) {
    const toLv = (rows?: Array<{ price: string; amount: string }>) =>
      (rows ?? [])
        .map((r) => [n(r.price), n(r.amount)] as const)
        .filter((r): r is readonly [number, number] => r[0] !== null && r[1] !== null)
        .map(([px, a]) => [px, a] as [number, number])
        .slice(0, 20);
    books.push({ exchangeId: "gemini", asset, bids: toLv(b.bids), asks: toLv(b.asks) });
  }
  if (Array.isArray(tradesRaw)) {
    for (const row of tradesRaw.slice(0, 16)) {
      const r = row as { price?: string; amount?: string; type?: string; timestamp?: number };
      const price = n(r.price);
      const qty = n(r.amount);
      if (!price || !qty) continue;
      trades.push({
        exchangeId: "gemini",
        asset,
        side: r.type === "sell" ? "sell" : "buy",
        price,
        quantity: qty,
        ts: r.timestamp ? r.timestamp * 1000 : Date.now(),
      });
    }
  }
  return { quotes, books, trades };
}

async function gate(asset: Asset): Promise<VenueSlice> {
  const p = XAU_SYMBOL.gate;
  const [ticker, book, tradesRaw] = await Promise.all([
    getSnapshotJson(`https://api.gateio.ws/api/v4/spot/tickers?currency_pair=${p}`),
    getSnapshotJson(`https://api.gateio.ws/api/v4/spot/order_book?currency_pair=${p}&limit=20`),
    getSnapshotJson(`https://api.gateio.ws/api/v4/spot/trades?currency_pair=${p}&limit=16`),
  ]);
  const quotes: SnapshotQuote[] = [];
  const books: SnapshotBook[] = [];
  const trades: SnapshotTrade[] = [];
  const t = Array.isArray(ticker) ? (ticker[0] as { last?: string; highest_bid?: string; lowest_ask?: string }) : null;
  const q = quote("gate", asset, n(t?.last), n(t?.highest_bid), n(t?.lowest_ask));
  if (q) quotes.push(q);
  const b = book as { bids?: unknown; asks?: unknown } | null;
  if (b) books.push({ exchangeId: "gate", asset, bids: levels(b.bids), asks: levels(b.asks) });
  if (Array.isArray(tradesRaw)) {
    for (const row of tradesRaw.slice(0, 16)) {
      const r = row as { price?: string; amount?: string; side?: string; create_time?: string };
      const price = n(r.price);
      const qty = n(r.amount);
      if (!price || !qty) continue;
      trades.push({
        exchangeId: "gate",
        asset,
        side: r.side === "sell" ? "sell" : "buy",
        price,
        quantity: qty,
        ts: r.create_time ? Number(r.create_time) * 1000 : Date.now(),
      });
    }
  }
  return { quotes, books, trades };
}

export async function fetchLiveSnapshot(): Promise<LiveSnapshot> {
  const asset: Asset = "XAU";
  const jobs = [coinbase(asset), kraken(asset), okx(asset), bitfinex(asset), bitstamp(asset), gemini(asset), gate(asset)];
  const [settled, ticker] = await Promise.all([
    Promise.allSettled(jobs),
    loadTicker(asset).catch(() => ({ ok: false as const })),
  ]);
  const quotes: SnapshotQuote[] = [];
  const books: SnapshotBook[] = [];
  const trades: SnapshotTrade[] = [];
  for (const r of settled) {
    if (r.status !== "fulfilled") continue;
    quotes.push(...r.value.quotes);
    books.push(...r.value.books);
    trades.push(...r.value.trades);
  }
  return {
    quotes,
    books,
    trades,
    tickers: {
      XAU: ticker.ok
        ? { last: ticker.last, changePct: ticker.changePct, high: ticker.high, low: ticker.low, volume: ticker.volume }
        : null,
    },
  };
}
