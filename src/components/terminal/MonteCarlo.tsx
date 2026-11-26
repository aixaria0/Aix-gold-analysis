import { useMemo } from "react";
import { HORIZON_LABEL } from "@/lib/engine/types";
import { expectedAt } from "@/lib/engine/prediction";
import { useI18n } from "@/lib/i18n";
import { useTerminal } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { cn, formatBps, formatPrice } from "@/lib/utils";

export function MonteCarlo() {
  const { t, horizon: horizonLabel } = useI18n();
  const now = useNow(200);
  const paths = useTerminal((s) => s.prediction?.paths);
  const asset = useTerminal((s) => s.asset);
  const horizon = useTerminal((s) => s.horizon);
  const watch = useTerminal((s) => s.watch);
  const spot = useTerminal((s) => s.prices[asset]);
  const ledger = useTerminal((s) => s.ledger);
  const d = useMemo(() => {
    if (!watch || !spot) return null;
    const w = 320;
    const h = 112;
    let min = Math.min(watch.p10, watch.spot0, spot);
    let max = Math.max(watch.p90, watch.spot0, spot);
    if (paths) {
      for (const p of paths) {
        for (const v of p) {
          if (v < min) min = v;
          if (v > max) max = v;
        }
      }
    }
    const pad = (max - min) * 0.1 || 1;
    min -= pad;
    max += pad;
    const y = (v: number) => ((max - v) / (max - min)) * h;
    const xAt = (t: number) => ((t - watch.t0) / Math.max(1, watch.t1 - watch.t0)) * w;
    const line = (pts: number[]) =>
      pts
        .map((v, i) => {
          const x = (i / Math.max(1, pts.length - 1)) * w;
          return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y(v).toFixed(1)}`;
        })
        .join(" ");
    const actual = watch.samples
      .map((s, i) => {
        const x = xAt(s.t);
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y(s.price).toFixed(1)}`;
      })
      .join(" ");
    const cone = `M0,${y(watch.spot0).toFixed(1)} L${w},${y(watch.p90).toFixed(1)} L${w},${y(watch.p10).toFixed(1)} Z`;
    const median = `M0,${y(watch.spot0).toFixed(1)} L${w},${y(watch.p50).toFixed(1)}`;
    return { w, h, y, xAt, line, actual, cone, median, paths: paths ?? [], up: watch.p50 >= watch.spot0 };
  }, [paths, watch, spot]);

  if (!d || !watch) return null;

  const progress = Math.min(1, Math.max(0, (now - watch.t0) / Math.max(1, watch.t1 - watch.t0)));
  const playX = progress * d.w;
  const playY = d.y(expectedAt(watch.spot0, watch.p50, progress));
  const nowY = d.y(spot || watch.spot0);

  return (
    <div className="border-t border-border px-4 py-3">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <div className="text-micro uppercase tracking-label text-subtle">
          {t("watching")} {horizonLabel(horizon)}
        </div>
        <div className="font-mono text-micro tabular text-muted">
          most possible{" "}
          <span className={d.up ? "text-bid" : "text-ask"}>{formatPrice(watch.p50, asset)}</span>
        </div>
      </div>
      <svg viewBox={`0 0 ${d.w} ${d.h}`} className="h-28 w-full" aria-hidden="true">
        <path d={d.cone} className={d.up ? "fill-bid/15" : "fill-ask/15"} />
        {d.paths.map((p, i) => (
          <path
            key={i}
            d={d.line(p)}
            fill="none"
            className="stroke-muted"
            strokeWidth="1"
            opacity={0.16 + (i % 4) * 0.04}
          />
        ))}
        <path
          d={d.median}
          fill="none"
          className={d.up ? "stroke-bid" : "stroke-ask"}
          strokeWidth="1.4"
          strokeDasharray="4 3"
        />
        {d.actual && (
          <path d={d.actual} fill="none" className="stroke-fg" strokeWidth="1.6" />
        )}
        <line
          x1={playX}
          y1={0}
          x2={playX}
          y2={d.h}
          className="stroke-accent"
          strokeWidth="1"
          opacity="0.45"
        />
        <circle cx={playX} cy={playY} r="3.2" className={d.up ? "fill-bid" : "fill-ask"} />
        <circle cx={playX} cy={nowY} r="3.2" className="fill-fg" />
      </svg>
      <div className="mt-1.5 flex justify-between text-micro text-subtle">
        <span>Open</span>
        <span className={cn(d.up ? "text-bid" : "text-ask")}>median path</span>
        <span>Expiry</span>
      </div>
      {ledger.length > 0 && (
        <div className="mt-3 flex flex-col gap-1.5">
          <div className="text-micro uppercase tracking-label text-subtle">Settled watches</div>
          {ledger.slice(0, 5).map((row) => (
            <div key={row.id} className="flex items-center justify-between gap-2 font-mono text-micro tabular">
              <span className="text-muted">{HORIZON_LABEL[row.horizon]}</span>
              <span className="text-fg">
                {formatPrice(row.p50, row.asset)} → {formatPrice(row.close, row.asset)}
              </span>
              <span className={row.dirHit ? "text-bid" : "text-ask"}>
                {row.dirHit ? "hit" : "miss"} {formatBps(row.realizedBps)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
