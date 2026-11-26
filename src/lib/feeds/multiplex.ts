import type { Asset, ExchangeId, FeedHealthStatus, MarketTrade, Ticker24h, TradeSide } from "@/lib/engine/types";
import { VenueBook } from "@/lib/engine/book";
import { classifyCohort } from "@/lib/engine/whale";
import { geminiUrl, WS_URL } from "./exchanges";
import { fetchLiveSnapshot } from "./snapshot";
import { fetchForexGold } from "./forex";
import { XAU_SYMBOL } from "./symbols";

export interface TickEvent {
  exchangeId: ExchangeId;
  asset: Asset;
  price: number;
  bid?: number;
  ask?: number;
  receivedAt: number;
}

export interface BookEvent {
  exchangeId: ExchangeId;
  asset: Asset;
  book: VenueBook;
  receivedAt: number;
}

export interface HealthEvent {
  exchangeId: ExchangeId;
  status: FeedHealthStatus;
  latencyMs: number;
  messageCount: number;
  receivedAt: number;
}

export interface FeedHandlers {
  onTick: (e: TickEvent) => void;
  onTrade: (e: MarketTrade) => void;
  onBook: (e: BookEvent) => void;
  onHealth: (e: HealthEvent) => void;
  onTicker?: (asset: Asset, ticker: Ticker24h) => void;
}

interface SocketState {
  ws: WebSocket | null;
  status: FeedHealthStatus;
  retries: number;
  timer: ReturnType<typeof setTimeout> | null;
  ping: ReturnType<typeof setInterval> | null;
  lastMsg: number;
  count: number;
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function assetFromPair(s: string): Asset | null {
  const u = s.toUpperCase();
  if (u.includes("PAXG") || u.includes("XAUT") || u.includes("XAU")) return "XAU";
  return null;
}

function mergeGoldTicker(base: Ticker24h | null, fx: Ticker24h | null): Ticker24h | null {
  if (!base && !fx) return null;
  const last = fx?.last || base?.last || 0;
  if (!last) return null;
  const highs = [base?.high, fx?.high].filter((n): n is number => !!n && n > 0);
  const lows = [base?.low, fx?.low].filter((n): n is number => !!n && n > 0);
  return {
    last,
    changePct: fx?.changePct ?? base?.changePct ?? 0,
    high: highs.length ? Math.max(...highs) : last,
    low: lows.length ? Math.min(...lows) : last,
    volume: base?.volume || 0,
  };
}

export class FeedMultiplex {
  private sockets = new Map<string, SocketState>();
  private books = new Map<string, VenueBook>();
  private bitfinexChan = new Map<number, { kind: "trade" | "book"; asset: Asset }>();
  private krakenChan = new Map<number, { kind: "trade" | "book"; asset: Asset }>();
  private stopped = false;
  private restTimer: ReturnType<typeof setInterval> | null = null;
  private healthTimer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private seenTrades = new Set<string>();

  constructor(private handlers: FeedHandlers) {}

  start() {
    this.stopped = false;
    this.connect("coinbase");
    this.connect("kraken");
    this.connect("okx");
    this.connect("bitfinex");
    this.connect("bitstamp");
    this.connect("gate");
    this.connectGemini("XAU");
    this.startSnapshotPoll();
    this.healthTimer = setInterval(() => this.scanHealth(), 1500);
  }

  stop() {
    this.stopped = true;
    if (this.restTimer) clearInterval(this.restTimer);
    if (this.healthTimer) clearInterval(this.healthTimer);
    for (const st of this.sockets.values()) {
      if (st.timer) clearTimeout(st.timer);
      if (st.ping) clearInterval(st.ping);
      try {
        st.ws?.close();
      } catch {
        /* ignore */
      }
    }
    this.sockets.clear();
  }

  private book(exchangeId: ExchangeId, asset: Asset): VenueBook {
    const key = `${exchangeId}:${asset}`;
    let b = this.books.get(key);
    if (!b) {
      b = new VenueBook();
      this.books.set(key, b);
    }
    return b;
  }

  private key(id: ExchangeId, extra = ""): string {
    return extra ? `${id}:${extra}` : id;
  }

  private state(key: string): SocketState {
    let s = this.sockets.get(key);
    if (!s) {
      s = { ws: null, status: "connecting", retries: 0, timer: null, ping: null, lastMsg: 0, count: 0 };
      this.sockets.set(key, s);
    }
    return s;
  }

  private emitHealth(id: ExchangeId, key?: string) {
    const s = this.state(key ?? id);
    this.handlers.onHealth({
      exchangeId: id,
      status: s.status,
      latencyMs: s.lastMsg ? Math.max(0, Date.now() - s.lastMsg) : 0,
      messageCount: s.count,
      receivedAt: s.lastMsg || Date.now(),
    });
  }

  private mark(id: ExchangeId, key?: string) {
    const s = this.state(key ?? id);
    s.lastMsg = Date.now();
    s.count += 1;
    if (s.status !== "healthy") {
      s.status = "healthy";
      this.emitHealth(id, key ?? id);
    }
  }

  private emitTick(exchangeId: ExchangeId, asset: Asset, price: number, bid?: number, ask?: number) {
    if (!Number.isFinite(price) || price <= 0) return;
    this.mark(exchangeId);
    this.handlers.onTick({ exchangeId, asset, price, bid, ask, receivedAt: Date.now() });
  }

  private emitTrade(
    exchangeId: ExchangeId,
    asset: Asset,
    side: TradeSide,
    price: number,
    quantity: number,
    ts?: number,
  ) {
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(quantity) || quantity <= 0) return;
    const receivedAt = Date.now();
    const stamp = ts ?? receivedAt;
    const key = `${exchangeId}:${asset}:${stamp}:${price}:${quantity}`;
    if (this.seenTrades.has(key)) return;
    this.seenTrades.add(key);
    if (this.seenTrades.size > 4000) {
      const trim = [...this.seenTrades].slice(0, 2000);
      for (const k of trim) this.seenTrades.delete(k);
    }
    this.mark(exchangeId);
    const notional = price * quantity;
    this.handlers.onTrade({
      exchangeId,
      asset,
      side,
      price,
      quantity,
      notional,
      sourceTimestamp: stamp,
      receivedAt,
      cohort: classifyCohort(notional),
    });
    this.emitTick(exchangeId, asset, price);
  }

  private emitBook(exchangeId: ExchangeId, asset: Asset) {
    this.mark(exchangeId);
    this.handlers.onBook({
      exchangeId,
      asset,
      book: this.book(exchangeId, asset),
      receivedAt: Date.now(),
    });
  }

  private connect(id: ExchangeId) {
    if (this.stopped) return;
    const st = this.state(id);
    st.status = "connecting";
    this.emitHealth(id);
    try {
      const ws = new WebSocket(WS_URL[id]);
      st.ws = ws;
      ws.onopen = () => {
        st.retries = 0;
        st.status = "healthy";
        this.subscribe(id, ws);
        this.emitHealth(id);
        if (id === "okx" || id === "bitstamp" || id === "gate") {
          if (st.ping) clearInterval(st.ping);
          st.ping = setInterval(() => {
            if (ws.readyState !== WebSocket.OPEN) return;
            if (id === "okx") ws.send("ping");
            else if (id === "gate") ws.send(JSON.stringify({ time: Math.floor(Date.now() / 1000), channel: "spot.ping" }));
            else ws.send(JSON.stringify({ event: "bts:heartbeat" }));
          }, 15_000);
        }
      };
      ws.onmessage = (ev) => this.onMessage(id, ev.data);
      ws.onerror = () => undefined;
      ws.onclose = () => this.scheduleReconnect(id);
    } catch {
      this.scheduleReconnect(id);
    }
  }

  private connectGemini(asset: Asset) {
    if (this.stopped) return;
    const key = this.key("gemini", asset);
    const st = this.state(key);
    st.status = "connecting";
    this.emitHealth("gemini", key);
    try {
      const ws = new WebSocket(geminiUrl(asset));
      st.ws = ws;
      ws.onopen = () => {
        st.retries = 0;
        st.status = "healthy";
        this.emitHealth("gemini", key);
      };
      ws.onmessage = (ev) => this.parseGemini(asset, ev.data);
      ws.onerror = () => undefined;
      ws.onclose = () => {
        if (this.stopped) return;
        st.status = "disconnected";
        st.ws = null;
        this.emitHealth("gemini", key);
        const delay = Math.min(12_000, 800 * 2 ** Math.min(st.retries, 5));
        st.retries += 1;
        st.timer = setTimeout(() => this.connectGemini(asset), delay);
      };
    } catch {
      st.timer = setTimeout(() => this.connectGemini(asset), 2000);
    }
  }

  private scheduleReconnect(id: ExchangeId) {
    if (this.stopped) return;
    const st = this.state(id);
    st.status = "disconnected";
    st.ws = null;
    if (st.ping) {
      clearInterval(st.ping);
      st.ping = null;
    }
    this.emitHealth(id);
    const delay = Math.min(12_000, 800 * 2 ** Math.min(st.retries, 5));
    st.retries += 1;
    st.timer = setTimeout(() => this.connect(id), delay);
  }

  private subscribe(id: ExchangeId, ws: WebSocket) {
    if (id === "coinbase") {
      ws.send(
        JSON.stringify({
          type: "subscribe",
          product_ids: [XAU_SYMBOL.coinbase],
          channels: ["ticker", "matches"],
        }),
      );
    } else if (id === "kraken") {
      ws.send(JSON.stringify({ event: "subscribe", pair: [XAU_SYMBOL.krakenWs], subscription: { name: "trade" } }));
      ws.send(
        JSON.stringify({ event: "subscribe", pair: [XAU_SYMBOL.krakenWs], subscription: { name: "book", depth: 10 } }),
      );
    } else if (id === "okx") {
      ws.send(
        JSON.stringify({
          op: "subscribe",
          args: [
            { channel: "trades", instId: XAU_SYMBOL.okx },
            { channel: "books5", instId: XAU_SYMBOL.okx },
          ],
        }),
      );
    } else if (id === "bitfinex") {
      ws.send(JSON.stringify({ event: "subscribe", channel: "trades", symbol: XAU_SYMBOL.bitfinex }));
      ws.send(
        JSON.stringify({ event: "subscribe", channel: "book", symbol: XAU_SYMBOL.bitfinex, prec: "P0", freq: "F0" }),
      );
    } else if (id === "bitstamp") {
      for (const ch of ["live_trades_paxgusd", "order_book_paxgusd"]) {
        ws.send(JSON.stringify({ event: "bts:subscribe", data: { channel: ch } }));
      }
    } else if (id === "gate") {
      const t = Math.floor(Date.now() / 1000);
      ws.send(JSON.stringify({ time: t, channel: "spot.trades", event: "subscribe", payload: [XAU_SYMBOL.gate] }));
      ws.send(
        JSON.stringify({ time: t, channel: "spot.order_book", event: "subscribe", payload: [XAU_SYMBOL.gate, "20", "100ms"] }),
      );
    }
  }

  private onMessage(id: ExchangeId, raw: unknown) {
    if (typeof raw !== "string") return;
    if (raw === "pong" || raw === "ping") return;
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (id === "coinbase") this.parseCoinbase(msg);
    else if (id === "kraken") this.parseKraken(msg);
    else if (id === "okx") this.parseOkx(msg);
    else if (id === "bitfinex") this.parseBitfinex(msg);
    else if (id === "bitstamp") this.parseBitstamp(msg);
    else if (id === "gate") this.parseGate(msg);
  }

  private parseCoinbase(msg: unknown) {
    if (!msg || typeof msg !== "object") return;
    const m = msg as Record<string, unknown>;
    const type = String(m.type ?? "");
    const asset = assetFromPair(String(m.product_id ?? ""));
    if (type === "ticker" && asset) {
      const price = num(m.price);
      const size = num(m.last_size) ?? 0;
      const side: TradeSide = String(m.side) === "sell" ? "sell" : "buy";
      if (price) {
        if (size > 0) this.emitTrade("coinbase", asset, side, price, size);
        this.emitTick("coinbase", asset, price, num(m.best_bid) ?? undefined, num(m.best_ask) ?? undefined);
      }
      return;
    }
    if ((type === "match" || type === "last_match") && asset) {
      const price = num(m.price);
      const size = num(m.size);
      const side: TradeSide = String(m.side) === "sell" ? "sell" : "buy";
      if (price && size) this.emitTrade("coinbase", asset, side, price, size);
      return;
    }
    if ((type === "l2update" || type === "snapshot") && asset) {
      const book = this.book("coinbase", asset);
      if (type === "snapshot") {
        const bids = (m.bids as Array<[string, string]> | undefined) ?? [];
        const asks = (m.asks as Array<[string, string]> | undefined) ?? [];
        book.applySnapshot(
          bids.map(([p, q]) => [Number(p), Number(q)]),
          asks.map(([p, q]) => [Number(p), Number(q)]),
          Date.now(),
        );
      } else {
        const changes = (m.changes as Array<[string, string, string]> | undefined) ?? [];
        for (const [side, p, q] of changes) {
          book.applyDelta(side === "buy" ? "bid" : "ask", Number(p), Number(q), Date.now());
        }
      }
      this.emitBook("coinbase", asset);
    }
  }

  private parseKraken(msg: unknown) {
    if (msg && typeof msg === "object" && !Array.isArray(msg)) {
      const m = msg as { event?: string; channelID?: number; pair?: string; subscription?: { name?: string } };
      if (m.event === "subscriptionStatus" && m.channelID && m.pair) {
        const asset = assetFromPair(m.pair);
        if (!asset) return;
        const name = m.subscription?.name ?? "";
        this.krakenChan.set(m.channelID, { kind: name.startsWith("book") ? "book" : "trade", asset });
      }
      return;
    }
    if (!Array.isArray(msg) || msg.length < 3) return;
    const chanId = msg[0] as number;
    const meta = this.krakenChan.get(chanId);
    const pair = String(msg[msg.length - 1] ?? "");
    const asset = meta?.asset ?? assetFromPair(pair);
    if (!asset) return;
    const channel = String(msg[msg.length - 2] ?? "");
    if (channel === "trade") {
      const trades = msg[1] as Array<[string, string, string, string, string, string]>;
      if (!Array.isArray(trades)) return;
      for (const t of trades) {
        this.emitTrade("kraken", asset, t[3] === "s" ? "sell" : "buy", Number(t[0]), Number(t[1]));
      }
      return;
    }
    if (channel.startsWith("book")) {
      const payload = msg[1] as Record<string, Array<[string, string, string]>>;
      const book = this.book("kraken", asset);
      if (payload.as && payload.bs) {
        book.applySnapshot(
          payload.bs.map(([p, q]) => [Number(p), Number(q)]),
          payload.as.map(([p, q]) => [Number(p), Number(q)]),
          Date.now(),
        );
      } else {
        for (const [p, q] of payload.a ?? []) book.applyDelta("ask", Number(p), Number(q), Date.now());
        for (const [p, q] of payload.b ?? []) book.applyDelta("bid", Number(p), Number(q), Date.now());
      }
      this.emitBook("kraken", asset);
    }
  }

  private parseOkx(msg: unknown) {
    if (!msg || typeof msg !== "object") return;
    const m = msg as { arg?: { channel?: string; instId?: string }; data?: Array<Record<string, unknown>> };
    const asset = assetFromPair(m.arg?.instId ?? "");
    if (!asset || !m.data) return;
    if (m.arg?.channel === "trades") {
      for (const t of m.data) {
        this.emitTrade("okx", asset, t.side === "sell" ? "sell" : "buy", Number(t.px), Number(t.sz));
      }
      return;
    }
    if (m.arg?.channel === "books5") {
      const d = m.data[0] as { bids?: Array<[string, string]>; asks?: Array<[string, string]> } | undefined;
      if (!d) return;
      this.book("okx", asset).applySnapshot(
        (d.bids ?? []).map(([p, q]) => [Number(p), Number(q)]),
        (d.asks ?? []).map(([p, q]) => [Number(p), Number(q)]),
        Date.now(),
      );
      this.emitBook("okx", asset);
    }
  }

  private parseBitfinex(msg: unknown) {
    if (msg && typeof msg === "object" && !Array.isArray(msg)) {
      const m = msg as { event?: string; chanId?: number; channel?: string; pair?: string; symbol?: string };
      if (m.event === "subscribed" && m.chanId) {
        const asset = assetFromPair(m.pair ?? m.symbol ?? "");
        if (!asset) return;
        this.bitfinexChan.set(m.chanId, { kind: m.channel === "book" ? "book" : "trade", asset });
      }
      return;
    }
    if (!Array.isArray(msg) || msg.length < 2) return;
    const meta = this.bitfinexChan.get(msg[0] as number);
    if (!meta) return;
    const payload = msg[1];
    if (payload === "hb") return;
    if (meta.kind === "trade") {
      if (payload === "te" || payload === "tu") {
        const t = msg[2] as [number, number, number, number];
        if (!t) return;
        this.emitTrade("bitfinex", meta.asset, t[2] > 0 ? "buy" : "sell", t[3], Math.abs(t[2]));
      } else if (Array.isArray(payload) && Array.isArray(payload[0])) {
        for (const t of payload as Array<[number, number, number, number]>) {
          this.emitTrade("bitfinex", meta.asset, t[2] > 0 ? "buy" : "sell", t[3], Math.abs(t[2]));
        }
      }
      return;
    }
    const book = this.book("bitfinex", meta.asset);
    const apply = (price: number, count: number, amount: number) => {
      book.applyDelta(amount > 0 ? "bid" : "ask", price, count === 0 ? 0 : Math.abs(amount), Date.now());
    };
    if (Array.isArray(payload) && Array.isArray(payload[0])) {
      for (const row of payload as Array<[number, number, number]>) apply(row[0], row[1], row[2]);
    } else if (Array.isArray(payload)) {
      const row = payload as [number, number, number];
      apply(row[0], row[1], row[2]);
    }
    this.emitBook("bitfinex", meta.asset);
  }

  private parseBitstamp(msg: unknown) {
    if (!msg || typeof msg !== "object") return;
    const m = msg as { event?: string; channel?: string; data?: Record<string, unknown> };
    const asset = assetFromPair(m.channel ?? "");
    if (!asset) return;
    if (m.event === "trade" && m.data) {
      const price = num(m.data.price);
      const qty = num(m.data.amount);
      if (price && qty) this.emitTrade("bitstamp", asset, Number(m.data.type) === 1 ? "sell" : "buy", price, qty);
      return;
    }
    if ((m.event === "data" || m.event === "order_book") && m.data) {
      const bids = (m.data.bids as Array<[string, string]> | undefined) ?? [];
      const asks = (m.data.asks as Array<[string, string]> | undefined) ?? [];
      this.book("bitstamp", asset).applySnapshot(
        bids.slice(0, 20).map(([p, q]) => [Number(p), Number(q)]),
        asks.slice(0, 20).map(([p, q]) => [Number(p), Number(q)]),
        Date.now(),
      );
      this.emitBook("bitstamp", asset);
    }
  }

  private parseGate(msg: unknown) {
    if (!msg || typeof msg !== "object") return;
    const m = msg as { channel?: string; event?: string; result?: unknown };
    if (m.event !== "update" && m.event !== "all") return;
    if (m.channel === "spot.trades") {
      const rows = Array.isArray(m.result) ? m.result : [m.result];
      for (const row of rows) {
        if (!row || typeof row !== "object") continue;
        const t = row as { currency_pair?: string; side?: string; price?: string; amount?: string };
        const asset = assetFromPair(t.currency_pair ?? "");
        if (!asset) continue;
        this.emitTrade("gate", asset, t.side === "sell" ? "sell" : "buy", Number(t.price), Number(t.amount));
      }
      return;
    }
    if (m.channel === "spot.order_book" && m.result && typeof m.result === "object") {
      const r = m.result as { s?: string; bids?: Array<[string, string]>; asks?: Array<[string, string]> };
      const asset = assetFromPair(r.s ?? "");
      if (!asset) return;
      this.book("gate", asset).applySnapshot(
        (r.bids ?? []).map(([p, q]) => [Number(p), Number(q)]),
        (r.asks ?? []).map(([p, q]) => [Number(p), Number(q)]),
        Date.now(),
      );
      this.emitBook("gate", asset);
    }
  }

  private parseGemini(asset: Asset, raw: unknown) {
    if (typeof raw !== "string") return;
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    const m = msg as { type?: string; events?: Array<Record<string, unknown>> };
    if (!m.events) return;
    const book = this.book("gemini", asset);
    let bookChanged = false;
    for (const ev of m.events) {
      if (ev.type === "trade") {
        const price = num(ev.price);
        const qty = num(ev.amount);
        const side: TradeSide = ev.makerSide === "bid" ? "sell" : "buy";
        if (price && qty) this.emitTrade("gemini", asset, side, price, qty);
      } else if (ev.type === "change") {
        const price = num(ev.price);
        const remaining = num(ev.remaining);
        if (price !== null && remaining !== null) {
          book.applyDelta(ev.side === "ask" ? "ask" : "bid", price, remaining, Date.now());
          bookChanged = true;
        }
      }
    }
    if (bookChanged) this.emitBook("gemini", asset);
  }

  private startSnapshotPoll() {
    const poll = async () => {
      if (this.stopped || this.polling) return;
      this.polling = true;
      try {
        const [snap, fx] = await Promise.all([fetchLiveSnapshot(), fetchForexGold()]);
        if (this.stopped) return;
        for (const q of [...snap.quotes, ...fx.quotes]) {
          this.emitTick(q.exchangeId, q.asset, q.price, q.bid ?? undefined, q.ask ?? undefined);
        }
        for (const b of snap.books) {
          if (b.bids.length === 0 && b.asks.length === 0) continue;
          this.book(b.exchangeId, b.asset).applySnapshot(b.bids, b.asks, Date.now());
          this.emitBook(b.exchangeId, b.asset);
        }
        for (const t of snap.trades) {
          this.emitTrade(t.exchangeId, t.asset, t.side, t.price, t.quantity, t.ts);
        }
        const base = snap.tickers.XAU;
        const ticker = mergeGoldTicker(base, fx.ticker);
        if (ticker && this.handlers.onTicker) this.handlers.onTicker("XAU", ticker);
      } catch {
        /* next cycle */
      } finally {
        this.polling = false;
      }
    };
    void poll();
    this.restTimer = setInterval(() => void poll(), 8_000);
  }

  private scanHealth() {
    const now = Date.now();
    for (const [key, st] of this.sockets) {
      const id = key.split(":")[0] as ExchangeId;
      if (st.status === "healthy" && st.lastMsg && now - st.lastMsg > 8_000) {
        st.status = "stale";
        this.emitHealth(id, key);
      }
    }
  }
}
