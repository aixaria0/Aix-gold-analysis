import type { Asset, Candle, ChartInterval, Ticker24h } from "@/lib/engine/types";
import { fetchMarketJson } from "./request";
import { XAU_SYMBOL } from "./symbols";

const COINBASE_GRAN: Record<Exclude<ChartInterval, "4h">, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "1d": 86400,
};

const KRAKEN_INTERVAL: Record<ChartInterval, number> = {
  "1m": 1,
  "5m": 5,
  "15m": 15,
  "1h": 60,
  "4h": 240,
  "1d": 1440,
};

const OKX_BAR: Record<ChartInterval, string> = {
  "1m": "1m",
  "5m": "5m",
  "15m": "15m",
  "1h": "1H",
  "4h": "4H",
  "1d": "1D",
};

const BITSTAMP_STEP: Record<ChartInterval, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "4h": 14400,
  "1d": 86400,
};

function product(_asset: Asset) {
  return XAU_SYMBOL.coinbase;
}

function krakenPair(_asset: Asset) {
  return XAU_SYMBOL.kraken;
}

function sortTrim(candles: Candle[], limit: number): Candle[] {
  return candles
    .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.time - b.time)
    .slice(-limit);
}

export async function loadKlines(asset: Asset, interval: ChartInterval, limit: number) {
  const fromCoinbase = interval === "4h" ? null : await fetchMarketJson(
    `https://api.exchange.coinbase.com/products/${product(asset)}/candles?granularity=${COINBASE_GRAN[interval]}`,
  );
  if (Array.isArray(fromCoinbase) && fromCoinbase.length > 0) {
    const candles = sortTrim(
      fromCoinbase.map((row: [number, number, number, number, number, number]) => ({
        time: row[0] * 1000,
        low: row[1],
        high: row[2],
        open: row[3],
        close: row[4],
        volume: row[5],
      })),
      limit,
    );
    if (candles.length > 0) return { ok: true as const, candles };
  }

  const fromKraken = await fetchMarketJson(
    `https://api.kraken.com/0/public/OHLC?pair=${krakenPair(asset)}&interval=${KRAKEN_INTERVAL[interval]}`,
  );
  if (fromKraken && typeof fromKraken === "object") {
    const json = fromKraken as { result?: Record<string, Array<Array<number | string>>> };
    const series = Object.values(json.result ?? {}).find((v) => Array.isArray(v) && Array.isArray(v[0]));
    if (series) {
      const candles = sortTrim(
        series.map((row) => ({
          time: Number(row[0]) * 1000,
          open: Number(row[1]),
          high: Number(row[2]),
          low: Number(row[3]),
          close: Number(row[4]),
          volume: Number(row[6]),
        })),
        limit,
      );
      if (candles.length > 0) return { ok: true as const, candles };
    }
  }

  const inst = XAU_SYMBOL.okx;
  const fromOkx = await fetchMarketJson(
    `https://www.okx.com/api/v5/market/candles?instId=${inst}&bar=${OKX_BAR[interval]}&limit=${Math.min(limit, 300)}`,
  );
  if (fromOkx && typeof fromOkx === "object") {
    const rows = (fromOkx as { data?: Array<string[]> }).data;
    if (rows && rows.length > 0) {
      const candles = sortTrim(
        rows.map((row) => ({
          time: Number(row[0]),
          open: Number(row[1]),
          high: Number(row[2]),
          low: Number(row[3]),
          close: Number(row[4]),
          volume: Number(row[5]),
        })),
        limit,
      );
      if (candles.length > 0) return { ok: true as const, candles };
    }
  }

  const stampPair = XAU_SYMBOL.bitstamp;
  const fromStamp = await fetchMarketJson(
    `https://www.bitstamp.net/api/v2/ohlc/${stampPair}/?step=${BITSTAMP_STEP[interval]}&limit=${Math.min(limit, 300)}`,
  );
  if (fromStamp && typeof fromStamp === "object") {
    const rows = (fromStamp as { data?: { ohlc?: Array<{ timestamp: string; open: string; high: string; low: string; close: string; volume: string }> } })
      .data?.ohlc;
    if (rows && rows.length > 0) {
      const candles = sortTrim(
        rows.map((row) => ({
          time: Number(row.timestamp) * 1000,
          open: Number(row.open),
          high: Number(row.high),
          low: Number(row.low),
          close: Number(row.close),
          volume: Number(row.volume),
        })),
        limit,
      );
      if (candles.length > 0) return { ok: true as const, candles };
    }
  }

  return { ok: false as const, candles: [] as Candle[] };
}

export async function loadTicker(asset: Asset): Promise<({ ok: true } & Ticker24h) | { ok: false }> {
  const cb = await fetchMarketJson(`https://api.exchange.coinbase.com/products/${product(asset)}/stats`);
  if (cb && typeof cb === "object") {
    const j = cb as { open: string; high: string; low: string; last: string; volume: string };
    const last = Number(j.last);
    const open = Number(j.open);
    if (last > 0) {
      return {
        ok: true,
        last,
        changePct: open > 0 ? ((last - open) / open) * 100 : 0,
        high: Number(j.high),
        low: Number(j.low),
        volume: Number(j.volume) * last,
      };
    }
  }

  const kr = await fetchMarketJson(`https://api.kraken.com/0/public/Ticker?pair=${krakenPair(asset)}`);
  if (kr && typeof kr === "object") {
    const j = kr as { result: Record<string, { c: string[]; o: string; h: string[]; l: string[]; v: string[] }> };
    const row = Object.values(j.result ?? {})[0];
    if (row) {
      const last = Number(row.c[0]);
      const open = Number(row.o);
      if (last > 0) {
        return {
          ok: true,
          last,
          changePct: open > 0 ? ((last - open) / open) * 100 : 0,
          high: Number(row.h[1]),
          low: Number(row.l[1]),
          volume: Number(row.v[1]) * last,
        };
      }
    }
  }

  const inst = XAU_SYMBOL.okx;
  const ox = await fetchMarketJson(`https://www.okx.com/api/v5/market/ticker?instId=${inst}`);
  if (ox && typeof ox === "object") {
    const t = (ox as { data?: Array<{ last?: string; open24h?: string; high24h?: string; low24h?: string; volCcy24h?: string }> }).data?.[0];
    if (t) {
      const last = Number(t.last);
      const open = Number(t.open24h);
      if (last > 0) {
        return {
          ok: true,
          last,
          changePct: open > 0 ? ((last - open) / open) * 100 : 0,
          high: Number(t.high24h),
          low: Number(t.low24h),
          volume: Number(t.volCcy24h) || 0,
        };
      }
    }
  }

  return { ok: false };
}
