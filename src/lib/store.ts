import { create } from "zustand";
import type {
  AggregatedBook,
  Asset,
  CalibrationBucket,
  Candle,
  ChartInterval,
  ExchangeId,
  ExchangeQuote,
  FlowWindow,
  Horizon,
  HorizonForecast,
  MarketTrade,
  OrderBookLevel,
  PredictionSnapshot,
  SpoofEvent,
  StopHuntEvent,
  WatchSession,
  WatchSettle,
} from "@/lib/engine/types";
import { EXCHANGES, HORIZON_MS, HORIZONS } from "@/lib/engine/types";
import { aggregateBooks, bookTick, VenueBook } from "@/lib/engine/book";
import { SpoofDetector } from "@/lib/engine/spoofing";
import { StopHuntDetector } from "@/lib/engine/stophunt";
import { accumulateFlow, emptyFlow } from "@/lib/engine/whale";
import { expectedAt, runEnsemble } from "@/lib/engine/prediction";
import type { OrderFlowInput } from "@/lib/engine/imbalance";
import { countLiveVenues, medianSpot } from "@/lib/engine/spot";
import { FeedMultiplex } from "@/lib/feeds/multiplex";
import { loadKlines } from "@/lib/feeds/klines";

const emptyQuotes = (): Record<ExchangeId, ExchangeQuote> => {
  const rec = {} as Record<ExchangeId, ExchangeQuote>;
  for (const id of EXCHANGES) {
    rec[id] = {
      exchangeId: id,
      asset: "XAU",
      price: 0,
      bid: null,
      ask: null,
      receivedAt: 0,
      status: "connecting",
      latencyMs: 0,
      messageCount: 0,
    };
  }
  return rec;
};

const emptyCal = (): Record<Horizon, CalibrationBucket> => {
  const rec = {} as Record<Horizon, CalibrationBucket>;
  for (const h of HORIZONS) rec[h] = { horizon: h, samples: 0, directionHits: 0, bandHits: 0 };
  return rec;
};

interface PendingCal {
  horizon: Horizon;
  t0: number;
  price0: number;
  p10: number;
  p50: number;
  p90: number;
  dir: "up" | "down" | "flat";
}

export interface TerminalState {
  asset: Asset;
  interval: ChartInterval;
  horizon: Horizon;
  historyPending: boolean;
  liveFeeds: number;
  quotes: Record<ExchangeId, ExchangeQuote>;
  prices: Record<Asset, number>;
  change24h: Record<Asset, number>;
  high24h: Record<Asset, number>;
  low24h: Record<Asset, number>;
  volume24h: Record<Asset, number>;
  candles: Record<Asset, Candle[]>;
  ticks: Array<{ t: number; p: number }>;
  trades: MarketTrade[];
  books: Map<string, VenueBook>;
  aggregated: AggregatedBook;
  flow: FlowWindow;
  spoofEvents: SpoofEvent[];
  huntEvents: StopHuntEvent[];
  prediction: PredictionSnapshot | null;
  calibration: Record<Horizon, CalibrationBucket>;
  watch: WatchSession | null;
  forecastTape: number[];
  ledger: WatchSettle[];
  lastSettle: WatchSettle | null;
  setInterval: (interval: ChartInterval) => void;
  setHorizon: (horizon: Horizon) => void;
  start: () => void;
  stop: () => void;
}

let multiplex: FeedMultiplex | null = null;
let engineTimer: ReturnType<typeof setInterval> | null = null;
let startCount = 0;
let historyRequest = 0;
const spoof = new SpoofDetector();
const hunt = new StopHuntDetector();
const pending: PendingCal[] = [];
let prevTop: OrderFlowInput = {
  prevBestBid: null,
  prevBestAsk: null,
  currBestBid: null,
  currBestAsk: null,
};
let lastEngine = 0;
let lastCal = 0;
function emptyBook(): AggregatedBook {
  return { bids: [], asks: [], bestBid: null, bestAsk: null, mid: null, spread: null, spreadBps: null };
}

type SetFn = (
  partial: Partial<TerminalState> | ((s: TerminalState) => Partial<TerminalState>),
) => void;

export const useTerminal = create<TerminalState>((set, get) => ({
  asset: "XAU",
  interval: "15m",
  horizon: "15m",
  historyPending: true,
  liveFeeds: 0,
  quotes: emptyQuotes(),
  prices: { XAU: 0 },
  change24h: { XAU: 0 },
  high24h: { XAU: 0 },
  low24h: { XAU: 0 },
  volume24h: { XAU: 0 },
  candles: { XAU: [] },
  ticks: [],
  trades: [],
  books: new Map(),
  aggregated: emptyBook(),
  flow: emptyFlow(),
  spoofEvents: [],
  huntEvents: [],
  prediction: null,
  calibration: emptyCal(),
  watch: null,
  forecastTape: [],
  ledger: [],
  lastSettle: null,

  setInterval: (interval) => {
    const state = get();
    if (interval === state.interval && (state.historyPending || state.candles[state.asset].length > 1)) return;
    set({ interval, candles: { XAU: [] } });
    void loadHistory(state.asset, interval, set);
  },
  setHorizon: (horizon) => {
    set({ horizon, watch: null, forecastTape: [] });
    recompute(set, get);
  },

  start: () => {
    startCount += 1;
    if (multiplex) return;
    const books = get().books.size ? get().books : new Map();
    set({ books });

    multiplex = new FeedMultiplex({
      onTick: (e) => {
        const prices = { ...get().prices, [e.asset]: e.price };
        if (e.asset !== get().asset) {
          set({ prices });
          return;
        }
        const quotes = { ...get().quotes };
        const q = quotes[e.exchangeId];
        quotes[e.exchangeId] = {
          ...q,
          asset: e.asset,
          price: e.price,
          bid: e.bid ?? q.bid,
          ask: e.ask ?? q.ask,
          receivedAt: e.receivedAt,
          status: "healthy",
        };
        const ticks = get().ticks;
        const next = ticks.length > 900 ? ticks.slice(-700) : ticks.slice();
        next.push({ t: e.receivedAt, p: e.price });
        const live = Object.values(quotes);
        const median = medianSpot(live, e.price, Date.now());
        if (median) prices[e.asset] = median;
        set({
          quotes,
          prices,
          ticks: next,
          liveFeeds: countLiveVenues(quotes),
          candles: {
            ...get().candles,
            [e.asset]: updateLastCandle(get().candles[e.asset], prices[e.asset] || e.price, e.receivedAt, get().interval),
          },
        });
      },
      onTrade: (e) => {
        if (e.asset !== get().asset) return;
        const trades = [e, ...get().trades].slice(0, 180);
        set({ trades, flow: accumulateFlow(trades, 60_000, Date.now()) });
      },
      onBook: (e) => {
        const key = `${e.exchangeId}:${e.asset}`;
        const map = get().books;
        map.set(key, e.book);
        if (e.asset !== get().asset) return;
        const now = Date.now();
        const venueBooks = new Map<ExchangeId, VenueBook>();
        for (const id of EXCHANGES) {
          const b = map.get(`${id}:${e.asset}`);
          if (b) venueBooks.set(id, b);
        }
        const tick = bookTick(e.asset, get().prices[e.asset] || 1);
        let aggregated = aggregateBooks(venueBooks, 18, tick);
        const whaleN = 12_000;
        const tagged = spoof.observe(e.exchangeId, e.asset, aggregated.bids, aggregated.asks, now, whaleN);
        const spoofPrices = new Set(tagged.filter((l) => l.spoof).map((l) => `${l.price}`));
        aggregated = {
          ...aggregated,
          bids: aggregated.bids.map((l) => (spoofPrices.has(String(l.price)) ? { ...l, spoof: true } : l)),
          asks: aggregated.asks.map((l) => (spoofPrices.has(String(l.price)) ? { ...l, spoof: true } : l)),
        };
        set({ aggregated, spoofEvents: spoof.recent(now, 30_000) });
      },
      onHealth: (e) => {
        const quotes = { ...get().quotes };
        const prev = quotes[e.exchangeId];
        const recent = prev.receivedAt && Date.now() - prev.receivedAt < 8_000;
        if (
          recent &&
          prev.status === "healthy" &&
          (e.status === "disconnected" || e.status === "connecting" || e.status === "stale")
        ) {
          return;
        }
        quotes[e.exchangeId] = {
          ...prev,
          status: e.status,
          latencyMs: e.latencyMs,
          messageCount: e.messageCount,
        };
        set({ quotes, liveFeeds: countLiveVenues(quotes) });
      },
      onTicker: (asset, t) => {
        useTerminal.setState((s) => ({
          change24h: { ...s.change24h, [asset]: t.changePct },
          high24h: { ...s.high24h, [asset]: t.high },
          low24h: { ...s.low24h, [asset]: t.low },
          volume24h: { ...s.volume24h, [asset]: t.volume > 0 ? t.volume : s.volume24h[asset] },
          prices: {
            ...s.prices,
            [asset]: s.prices[asset] || t.last,
          },
        }));
      },
    });
    multiplex.start();
    void loadHistory(get().asset, get().interval, set);

    engineTimer = setInterval(() => {
      recompute(set, get);
    }, 400);
  },

  stop: () => {
    startCount = Math.max(0, startCount - 1);
    if (startCount > 0) return;
    historyRequest += 1;
    multiplex?.stop();
    multiplex = null;
    if (engineTimer) clearInterval(engineTimer);
    engineTimer = null;
  },
}));

function updateLastCandle(
  candles: Candle[],
  price: number,
  now: number,
  interval: ChartInterval,
): Candle[] {
  if (candles.length === 0) return candles;
  const ms =
    interval === "1m"
      ? 60_000
      : interval === "5m"
        ? 300_000
        : interval === "15m"
          ? 900_000
          : interval === "1h"
            ? 3_600_000
            : interval === "4h"
              ? 14_400_000
              : 86_400_000;
  const last = candles[candles.length - 1]!;
  if (now - last.time < ms) {
    const next = candles.slice();
    next[next.length - 1] = {
      ...last,
      high: Math.max(last.high, price),
      low: Math.min(last.low, price),
      close: price,
    };
    return next;
  }
  return [...candles.slice(-239), { time: now, open: last.close, high: price, low: price, close: price, volume: 0 }];
}

async function loadHistory(asset: Asset, interval: ChartInterval, set: SetFn) {
  const request = ++historyRequest;
  set({ historyPending: true });
  try {
    const result = await loadKlines(asset, interval, 240);
    if (request !== historyRequest || !result.ok || result.candles.length < 2) return;
    set((state) => ({
      candles: { ...state.candles, [asset]: result.candles },
      prices: state.prices[asset]
        ? state.prices
        : { ...state.prices, [asset]: result.candles.at(-1)!.close },
    }));
  } catch {
    // The chart can be retried by selecting the interval again.
  } finally {
    if (request === historyRequest) set({ historyPending: false });
  }
}

function recompute(set: SetFn, get: () => TerminalState) {
  const now = Date.now();
  if (now - lastEngine < 280) return;
  lastEngine = now;
  const s = get();
  const liveFeeds = countLiveVenues(s.quotes, now);
  if (!liveFeeds) {
    if (s.liveFeeds || s.prediction) {
      pending.length = 0;
      set({ liveFeeds: 0, prediction: null, watch: null, forecastTape: [] });
    }
    return;
  }
  const live = Object.values(s.quotes);
  const spot = medianSpot(live, 0, now);
  if (!spot) return;
  hunt.observe(s.asset, s.candles[s.asset], s.trades, now);
  const topBid: OrderBookLevel | null = s.aggregated.bids[0] ?? null;
  const topAsk: OrderBookLevel | null = s.aggregated.asks[0] ?? null;
  const ofi: OrderFlowInput = {
    prevBestBid: prevTop.currBestBid,
    prevBestAsk: prevTop.currBestAsk,
    currBestBid: topBid,
    currBestAsk: topAsk,
  };
  prevTop = ofi;
  const prior = get().watch;
  const trackingBps =
    prior && prior.samples.length
      ? ((spot - prior.samples[prior.samples.length - 1]!.expected) /
          Math.max(1e-9, prior.samples[prior.samples.length - 1]!.expected)) *
        10_000
      : null;
  const prediction = runEnsemble({
    asset: s.asset,
    spot,
    book: s.aggregated,
    candles: s.candles[s.asset],
    flow: s.flow,
    quotes: live,
    trades: s.trades,
    spoofPressure: spoof.pressure(now),
    huntPenalty: hunt.penalty(now),
    orderFlow: ofi,
    now,
    horizon: s.horizon,
    trackingBps,
    otherSpot: 0,
    change24h: s.change24h,
  });
  const f = prediction.horizons[s.horizon];
  let ledger = s.ledger;
  let lastSettle = s.lastSettle;
  if (s.watch && (now >= s.watch.t1 || s.watch.asset !== s.asset || s.watch.horizon !== s.horizon)) {
    const elapsed = now - s.watch.t0;
    const span = Math.max(1, s.watch.t1 - s.watch.t0);
    if (elapsed > span * 0.2 || now >= s.watch.t1) {
      lastSettle = settleWatch(s.watch, spot);
      ledger = [lastSettle, ...ledger].slice(0, 16);
    }
  }
  const watch = advanceWatch(s.watch, s.asset, s.horizon, spot, f, now);
  const rolled = !s.watch || s.watch.id !== watch.id;
  const forecastTape = rolled
    ? [f.p50]
    : (s.forecastTape.length > 72 ? s.forecastTape.slice(-56) : s.forecastTape).concat(f.p50);

  if (now - lastCal > 5_000) {
    lastCal = now;
    for (const h of HORIZONS) {
      const hf = prediction.horizons[h];
      pending.push({
        horizon: h,
        t0: now,
        price0: spot,
        p10: hf.p10,
        p50: hf.p50,
        p90: hf.p90,
        dir: hf.direction,
      });
    }
    if (pending.length > 220) pending.splice(0, pending.length - 180);
  }

  const calibration = { ...s.calibration };
  const still: PendingCal[] = [];
  for (const p of pending) {
    const due = p.t0 + HORIZON_MS[p.horizon];
    const short = p.horizon === "1s" || p.horizon === "5s" || p.horizon === "15s";
    if (short && now >= due) {
      const bucket = { ...calibration[p.horizon] };
      bucket.samples += 1;
      const moved = spot - p.price0;
      const hit =
        p.dir === "flat" ? Math.abs(moved) / p.price0 < 0.0004 : p.dir === "up" ? moved >= 0 : moved <= 0;
      if (hit) bucket.directionHits += 1;
      if (spot >= Math.min(p.p10, p.p90) && spot <= Math.max(p.p10, p.p90)) bucket.bandHits += 1;
      calibration[p.horizon] = bucket;
    } else {
      still.push(p);
    }
  }
  pending.length = 0;
  pending.push(...still);

  set({
    prediction,
    huntEvents: hunt.events.slice(0, 12),
    calibration,
    flow: accumulateFlow(s.trades, 60_000, now),
    liveFeeds,
    prices: { ...s.prices, [s.asset]: spot },
    watch,
    forecastTape,
    ledger,
    lastSettle,
  });
}

function advanceWatch(
  prev: WatchSession | null,
  asset: Asset,
  horizon: Horizon,
  spot: number,
  f: HorizonForecast,
  now: number,
): WatchSession {
  const dead = !prev || prev.asset !== asset || prev.horizon !== horizon || now >= prev.t1;
  if (dead) {
    return {
      id: `${asset}:${horizon}:${now}`,
      asset,
      horizon,
      t0: now,
      t1: now + HORIZON_MS[horizon],
      spot0: spot,
      p10: f.p10,
      p50: f.p50,
      p90: f.p90,
      samples: [{ t: now, price: spot, expected: spot }],
    };
  }
  const span = prev.t1 - prev.t0;
  const progress = span > 0 ? (now - prev.t0) / span : 1;
  const expected = expectedAt(prev.spot0, prev.p50, progress);
  const sample = { t: now, price: spot, expected };
  const samples =
    prev.samples.length >= 96
      ? [prev.samples[0]!, ...prev.samples.slice(2), sample]
      : [...prev.samples, sample];
  return { ...prev, samples };
}

function settleWatch(watch: WatchSession, close: number): WatchSettle {
  const expectedBps = watch.spot0 > 0 ? ((watch.p50 - watch.spot0) / watch.spot0) * 10_000 : 0;
  const realizedBps = watch.spot0 > 0 ? ((close - watch.spot0) / watch.spot0) * 10_000 : 0;
  const last = watch.samples[watch.samples.length - 1];
  const trackingBps =
    last && last.expected > 0 ? ((close - last.expected) / last.expected) * 10_000 : realizedBps - expectedBps;
  const dirHit =
    Math.abs(expectedBps) < 0.8 ? Math.abs(realizedBps) < 1.2 : Math.sign(realizedBps) === Math.sign(expectedBps);
  const lo = Math.min(watch.p10, watch.p90);
  const hi = Math.max(watch.p10, watch.p90);
  return {
    id: watch.id,
    asset: watch.asset,
    horizon: watch.horizon,
    t0: watch.t0,
    t1: watch.t1,
    spot0: watch.spot0,
    p50: watch.p50,
    close,
    expectedBps,
    realizedBps,
    dirHit,
    bandHit: close >= lo && close <= hi,
    trackingBps,
  };
}
