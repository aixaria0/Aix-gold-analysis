import type { Candle } from "./types";
import type { Fitness, Genome } from "./genome";
import { mean, stdDev } from "./math";

const FEE = 0.0004;
const START = 10_000;

export interface LiveBot {
  genome: Genome;
  cash: number;
  qty: number;
  avg: number;
  peak: number;
  maxDd: number;
  trades: number;
  wins: number;
  lastIndex: number;
}

export interface GridFill {
  t: number;
  side: "buy" | "sell";
  kind: "entry" | "tp" | "stop" | "flat";
  price: number;
  qty: number;
  pnl: number;
}

function rollingHigh(c: readonly Candle[], i: number, n: number) {
  let h = 0;
  for (let k = i - n + 1; k <= i; k++) h = Math.max(h, c[k]!.high);
  return h;
}

function rollingLow(c: readonly Candle[], i: number, n: number) {
  let l = Infinity;
  for (let k = i - n + 1; k <= i; k++) l = Math.min(l, c[k]!.low);
  return l;
}

function wantEntry(g: Genome, c: readonly Candle[], i: number): boolean {
  const n = Math.min(g.lookback, i);
  if (n < 6) return false;
  const closes: number[] = [];
  for (let k = i - n + 1; k <= i; k++) closes.push(c[k]!.close);
  const m = mean(closes);
  const s = Math.max(stdDev(closes), m * 0.0004);
  const px = c[i]!.close;
  const z = (px - m) / s;
  if (g.species === "momentum") return z >= g.entryZ;
  if (g.species === "meanrev") return z <= -g.entryZ;
  if (g.species === "breakout") return px >= rollingHigh(c, i - 1, n) * (1 + g.entryZ * 0.0008);
  const lo = rollingLow(c, i, n);
  const hi = rollingHigh(c, i, n);
  const mid = (lo + hi) / 2;
  return px <= mid - ((hi - lo) * g.spacing) / 100;
}

function sizeUsd(g: Genome, cash: number, depth: number) {
  const base = cash * 0.18;
  return base * Math.pow(g.mult, Math.min(depth, g.levels - 1));
}

export function runWindow(g: Genome, candles: readonly Candle[]): {
  ret: number;
  dd: number;
  trades: number;
  wins: number;
  equity: number[];
} {
  let cash = START;
  let qty = 0;
  let avg = 0;
  let peak = START;
  let maxDd = 0;
  let trades = 0;
  let wins = 0;
  const equity: number[] = [];
  const start = Math.max(g.lookback, 8);

  for (let i = start; i < candles.length; i++) {
    const px = candles[i]!.close;
    if (qty > 0) {
      const tp = avg * (1 + g.tp / 100);
      const sl = avg * (1 - g.stop / 100);
      if (candles[i]!.high >= tp || candles[i]!.low <= sl || i === candles.length - 1) {
        const fill = candles[i]!.high >= tp ? tp : candles[i]!.low <= sl ? sl : px;
        const proceeds = qty * fill * (1 - FEE);
        const cost = qty * avg;
        const pnl = proceeds - cost;
        cash += proceeds;
        if (pnl > 0) wins += 1;
        trades += 1;
        qty = 0;
        avg = 0;
      }
    } else if (wantEntry(g, candles, i) && cash > 200) {
      const usd = Math.min(sizeUsd(g, cash, 0), cash * 0.85);
      const fill = px * (1 + FEE);
      const q = usd / fill;
      if (q > 0) {
        cash -= usd;
        qty = q;
        avg = fill;
      }
    }
    const eq = cash + qty * px;
    equity.push(eq);
    peak = Math.max(peak, eq);
    maxDd = Math.max(maxDd, (peak - eq) / peak);
  }

  const last = equity[equity.length - 1] ?? START;
  return { ret: last / START - 1, dd: maxDd, trades, wins, equity };
}

export function scoreGenome(g: Genome, candles: readonly Candle[]): Fitness {
  const n = candles.length;
  const split = Math.max(24, Math.floor(n * 0.7));
  const train = candles.slice(0, split);
  const oos = candles.slice(split);
  const tr = runWindow(g, train);
  const os = oos.length >= 12 ? runWindow(g, oos) : { ret: 0, dd: 1, trades: 0, wins: 0, equity: [] };
  const bh =
    oos.length >= 2 ? oos[oos.length - 1]!.close / oos[0]!.close - 1 : 0;
  const wr = os.trades > 0 ? os.wins / os.trades : 0;
  const fit = tr.ret - 0.6 * tr.dd - (tr.trades < 4 ? 0.08 : 0);
  const gated = os.ret > 0.002 && os.dd < 0.1 && os.trades >= 3 && wr >= 0.45;
  return {
    trainRet: tr.ret,
    trainDd: tr.dd,
    oosRet: os.ret,
    oosDd: os.dd,
    oosTrades: os.trades,
    oosWins: os.wins,
    oosWinRate: wr,
    buyHold: bh,
    fitness: fit,
    gated,
    equity: os.equity.length ? os.equity : tr.equity,
  };
}

export function makeLive(g: Genome): LiveBot {
  return { genome: g, cash: START, qty: 0, avg: 0, peak: START, maxDd: 0, trades: 0, wins: 0, lastIndex: 0 };
}

export function stepLive(
  bot: LiveBot,
  candles: readonly Candle[],
  now: number,
): { bot: LiveBot; fills: GridFill[] } {
  const fills: GridFill[] = [];
  const next = { ...bot };
  const g = next.genome;
  const start = Math.max(g.lookback, next.lastIndex, 8);
  for (let i = start; i < candles.length; i++) {
    const px = candles[i]!.close;
    const t = candles[i]!.time;
    if (next.qty > 0) {
      const tp = next.avg * (1 + g.tp / 100);
      const sl = next.avg * (1 - g.stop / 100);
      const hitTp = candles[i]!.high >= tp;
      const hitSl = candles[i]!.low <= sl;
      if (hitTp || hitSl) {
        const fill = hitTp ? tp : sl;
        const proceeds = next.qty * fill * (1 - FEE);
        const pnl = proceeds - next.qty * next.avg;
        fills.push({
          t: t || now,
          side: "sell",
          kind: hitTp ? "tp" : "stop",
          price: fill,
          qty: next.qty,
          pnl,
        });
        next.cash += proceeds;
        if (pnl > 0) next.wins += 1;
        next.trades += 1;
        next.qty = 0;
        next.avg = 0;
      }
    } else if (wantEntry(g, candles, i) && next.cash > 200) {
      const usd = Math.min(sizeUsd(g, next.cash, 0), next.cash * 0.85);
      const fill = px * (1 + FEE);
      const q = usd / fill;
      if (q > 0) {
        next.cash -= usd;
        next.qty = q;
        next.avg = fill;
        fills.push({ t: t || now, side: "buy", kind: "entry", price: fill, qty: q, pnl: 0 });
      }
    }
    const eq = next.cash + next.qty * px;
    next.peak = Math.max(next.peak, eq);
    next.maxDd = Math.max(next.maxDd, (next.peak - eq) / next.peak);
    next.lastIndex = i + 1;
  }
  return { bot: next, fills };
}

export function liveEquity(bot: LiveBot, spot: number) {
  return bot.cash + bot.qty * (spot || 0);
}
