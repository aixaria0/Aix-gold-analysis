import { useMemo } from "react";
import { useI18n } from "@/lib/i18n";
import { useTerminal } from "@/lib/store";
import { cn, formatPrice, formatQty } from "@/lib/utils";

export function OrderBook() {
  const { t } = useI18n();
  const asset = useTerminal((s) => s.asset);
  const book = useTerminal((s) => s.aggregated);
  const bids = book.bids.slice(0, 12);
  const asks = book.asks.slice(0, 12);
  const max = Math.max(...bids.map((l) => l.quantity), ...asks.map((l) => l.quantity), 0.0001);
  const depth = useMemo(() => {
    const bidCum: number[] = [];
    const askCum: number[] = [];
    let b = 0;
    let a = 0;
    for (const l of bids) {
      b += l.quantity;
      bidCum.push(b);
    }
    for (const l of asks) {
      a += l.quantity;
      askCum.push(a);
    }
    const peak = Math.max(b, a, 0.0001);
    return { bidCum, askCum, peak };
  }, [bids, asks]);

  return (
    <section className="flex min-h-56 flex-col bg-bg">
      <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <h2 className="text-2xs text-subtle">{t("bookTitle")}</h2>
        <span className="font-mono text-micro tabular text-muted">
          {book.spreadBps !== null ? `${book.spreadBps.toFixed(1)} bps` : "—"}
        </span>
      </div>
      <DepthSpark bids={depth.bidCum} asks={depth.askCum} peak={depth.peak} />
      <div className="grid grid-cols-2 text-micro uppercase tracking-wide text-subtle">
        <div className="px-4 py-1.5">Bid</div>
        <div className="px-4 py-1.5 text-right">Ask</div>
      </div>
      <div className="grid flex-1 grid-cols-2 overflow-hidden">
        {bids.length === 0 && asks.length === 0 ? (
          <div className="col-span-2 px-4 py-6 text-sm text-muted">Waiting for aggregated depth…</div>
        ) : (
          <>
            <div>
              {bids.map((l, i) => (
                <Row
                  key={`b-${l.price}`}
                  price={formatPrice(l.price, asset)}
                  qty={formatQty(l.quantity, asset)}
                  frac={l.quantity / max}
                  cum={depth.bidCum[i]! / depth.peak}
                  side="bid"
                  spoof={!!l.spoof}
                  align="left"
                />
              ))}
            </div>
            <div>
              {asks.map((l, i) => (
                <Row
                  key={`a-${l.price}`}
                  price={formatPrice(l.price, asset)}
                  qty={formatQty(l.quantity, asset)}
                  frac={l.quantity / max}
                  cum={depth.askCum[i]! / depth.peak}
                  side="ask"
                  spoof={!!l.spoof}
                  align="right"
                />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function DepthSpark({ bids, asks, peak }: { bids: number[]; asks: number[]; peak: number }) {
  if (bids.length < 2 && asks.length < 2) return null;
  const w = 320;
  const h = 36;
  const path = (vals: number[], dir: 1 | -1) => {
    if (vals.length === 0) return "";
    const pts = vals.map((v, i) => {
      const x = 160 + dir * ((i + 1) / Math.max(1, vals.length)) * 150;
      const y = h - (v / peak) * (h - 4);
      return `${i === 0 ? "M160," + h + " L" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const endX = 160 + dir * 150;
    return `${pts.join(" ")} L${endX},${h} Z`;
  };
  return (
    <div className="px-4 pt-2">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-8 w-full" aria-hidden="true">
        <path d={path(bids, -1)} className="fill-bid/20" />
        <path d={path(asks, 1)} className="fill-ask/20" />
      </svg>
    </div>
  );
}

function Row({
  price,
  qty,
  frac,
  cum,
  side,
  spoof,
  align,
}: {
  price: string;
  qty: string;
  frac: number;
  cum: number;
  side: "bid" | "ask";
  spoof: boolean;
  align: "left" | "right";
}) {
  return (
    <div
      className={cn(
        "relative flex h-7 items-center justify-between px-4 font-mono text-2xs tabular",
        spoof && "opacity-35",
      )}
    >
      <div
        className={cn("absolute inset-y-0", side === "bid" ? "left-0 bg-bid/10" : "right-0 bg-ask/10")}
        style={{ width: `${Math.min(100, cum * 100)}%` }}
      />
      <div
        className={cn("absolute inset-y-0", side === "bid" ? "left-0 bg-bid/20" : "right-0 bg-ask/20")}
        style={{ width: `${Math.min(100, frac * 100)}%` }}
      />
      {align === "left" ? (
        <>
          <span className={cn("relative", side === "bid" ? "text-bid" : "text-ask")}>{price}</span>
          <span className="relative text-muted">{qty}</span>
        </>
      ) : (
        <>
          <span className="relative text-muted">{qty}</span>
          <span className={cn("relative", side === "bid" ? "text-bid" : "text-ask")}>{price}</span>
        </>
      )}
      {spoof && <span className="relative ml-1 text-micro uppercase tracking-wide text-warn">fake</span>}
    </div>
  );
}
