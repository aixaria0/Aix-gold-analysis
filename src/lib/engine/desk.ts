import type { Horizon, HorizonForecast } from "./types";
import { HORIZON_MS } from "./types";
import { clamp } from "./math";

export type ContractSide = "up" | "down" | "set";

export interface DeskQuote {
  fairUp: number;
  quotedUp: number;
  quotedDown: number;
  cost: number;
  edge: number;
  lean: "up" | "down" | "flat";
}

export interface DeskFill {
  id: string;
  t: number;
  side: ContractSide;
  price: number;
  other?: number;
  size: number;
  reason: string;
  pnl?: number;
}

export interface OpenContract {
  id: string;
  side: ContractSide;
  upPx: number;
  downPx: number;
  size: number;
  t0: number;
  t1: number;
  spot0: number;
  horizon: Horizon;
}

export interface DeskState {
  cash: number;
  upShares: number;
  downShares: number;
  avgUp: number;
  avgDown: number;
  realized: number;
  fills: DeskFill[];
  open: OpenContract[];
  lastQuote: DeskQuote | null;
  trades: number;
  wins: number;
  seq: number;
}

const TICKET = 3;

export function emptyDesk(): DeskState {
  return {
    cash: 500,
    upShares: 0,
    downShares: 0,
    avgUp: 0,
    avgDown: 0,
    realized: 0,
    fills: [],
    open: [],
    lastQuote: null,
    trades: 0,
    wins: 0,
    seq: 1,
  };
}

export function quoteDesk(
  forecast: HorizonForecast | null | undefined,
  buyRatio: number,
  spreadBps: number | null,
): DeskQuote | null {
  if (!forecast) return null;
  const fairUp = clamp(forecast.bullProbability / 100, 0.02, 0.98);
  const lean = clamp((buyRatio - 0.5) * 0.22, -0.08, 0.08);
  const friction = clamp((spreadBps ?? 1.2) / 10_000, 0.0004, 0.012);
  const quotedUp = clamp(fairUp + lean * 0.5, 0.03, 0.97);
  const quotedDown = clamp(1 - fairUp - lean * 0.35 + friction, 0.03, 0.97);
  const cost = quotedUp + quotedDown;
  const edge = 1 - cost;
  const dir: DeskQuote["lean"] =
    quotedUp < fairUp - 0.018 ? "up" : quotedDown < 1 - fairUp - 0.018 ? "down" : "flat";
  return { fairUp, quotedUp, quotedDown, cost, edge, lean: dir };
}

function pushFill(desk: DeskState, fill: Omit<DeskFill, "id">): DeskState {
  const id = `f${desk.seq}`;
  return {
    ...desk,
    seq: desk.seq + 1,
    fills: [{ ...fill, id }, ...desk.fills].slice(0, 80),
  };
}

export function stepDesk(
  desk: DeskState,
  quote: DeskQuote,
  spot: number,
  horizon: Horizon,
  now: number,
): DeskState {
  if (!spot || !Number.isFinite(spot)) return { ...desk, lastQuote: quote };
  let next = settleDue({ ...desk, lastQuote: quote }, spot, now);

  const size = TICKET;
  if (next.cash < size) return next;

  if (quote.cost < 0.997 && quote.edge > 0.0015) {
    const upPx = quote.quotedUp;
    const downPx = quote.quotedDown;
    const cost = (upPx + downPx) * size;
    if (next.cash >= cost) {
      next = {
        ...next,
        cash: next.cash - cost,
        upShares: next.upShares + size,
        downShares: next.downShares + size,
        avgUp: (next.avgUp * next.upShares + upPx * size) / (next.upShares + size || 1),
        avgDown: (next.avgDown * next.downShares + downPx * size) / (next.downShares + size || 1),
        trades: next.trades + 1,
        open: [
          ...next.open,
          {
            id: `c${next.seq}`,
            side: "set",
            upPx,
            downPx,
            size,
            t0: now,
            t1: now + HORIZON_MS[horizon],
            spot0: spot,
            horizon,
          },
        ],
      };
      next = pushFill(next, {
        t: now,
        side: "set",
        price: upPx,
        other: downPx,
        size,
        reason: `complete set ${((upPx + downPx) * 100).toFixed(1)}¢`,
      });
    }
    return next;
  }

  if (quote.lean === "up" && next.cash >= quote.quotedUp * size) {
    const px = quote.quotedUp;
    next = {
      ...next,
      cash: next.cash - px * size,
      upShares: next.upShares + size,
      avgUp: (next.avgUp * (next.upShares - size) + px * size) / (next.upShares || 1),
      trades: next.trades + 1,
      open: [
        ...next.open,
        {
          id: `c${next.seq}`,
          side: "up",
          upPx: px,
          downPx: 0,
          size,
          t0: now,
          t1: now + HORIZON_MS[horizon],
          spot0: spot,
          horizon,
        },
      ],
    };
    next = pushFill(next, { t: now, side: "up", price: px, size, reason: "undervalued up" });
  } else if (quote.lean === "down" && next.cash >= quote.quotedDown * size) {
    const px = quote.quotedDown;
    next = {
      ...next,
      cash: next.cash - px * size,
      downShares: next.downShares + size,
      avgDown: (next.avgDown * (next.downShares - size) + px * size) / (next.downShares || 1),
      trades: next.trades + 1,
      open: [
        ...next.open,
        {
          id: `c${next.seq}`,
          side: "down",
          upPx: 0,
          downPx: px,
          size,
          t0: now,
          t1: now + HORIZON_MS[horizon],
          spot0: spot,
          horizon,
        },
      ],
    };
    next = pushFill(next, { t: now, side: "down", price: px, size, reason: "undervalued down" });
  }
  return next;
}

function settleDue(desk: DeskState, spot: number, now: number): DeskState {
  const due = desk.open.filter((c) => now >= c.t1);
  if (due.length === 0) return desk;
  let next = { ...desk, open: desk.open.filter((c) => now < c.t1) };
  for (const c of due) {
    const upWins = spot >= c.spot0;
    let pnl: number;
    if (c.side === "set") {
      const payout = c.size * 1;
      const cost = (c.upPx + c.downPx) * c.size;
      pnl = payout - cost;
      next.cash += payout;
      next.upShares = Math.max(0, next.upShares - c.size);
      next.downShares = Math.max(0, next.downShares - c.size);
    } else if (c.side === "up") {
      const payout = upWins ? c.size : 0;
      pnl = payout - c.upPx * c.size;
      next.cash += payout;
      next.upShares = Math.max(0, next.upShares - c.size);
    } else {
      const payout = upWins ? 0 : c.size;
      pnl = payout - c.downPx * c.size;
      next.cash += payout;
      next.downShares = Math.max(0, next.downShares - c.size);
    }
    next.realized += pnl;
    if (pnl > 0) next.wins += 1;
    next = pushFill(next, {
      t: now,
      side: c.side,
      price: c.side === "down" ? c.downPx : c.upPx,
      other: c.side === "set" ? c.downPx : undefined,
      size: c.size,
      reason: upWins ? "expiry up" : "expiry down",
      pnl,
    });
  }
  return next;
}

export function deskMark(desk: DeskState, quote: DeskQuote | null) {
  if (!quote) return desk.cash;
  return desk.cash + desk.upShares * quote.quotedUp + desk.downShares * quote.quotedDown;
}

export function completeSets(desk: DeskState) {
  return Math.min(desk.upShares, desk.downShares);
}

export function unhedged(desk: DeskState) {
  return Math.abs(desk.upShares - desk.downShares);
}
