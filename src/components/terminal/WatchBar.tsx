import { useI18n, explain } from "@/lib/i18n";
import { useTerminal } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { cn, formatBps, formatPct, formatPrice, formatRemain } from "@/lib/utils";

export function WatchBar() {
  const now = useNow(200);
  const { lang, action: actionLabel, horizon: horizonLabel, t } = useI18n();
  const asset = useTerminal((s) => s.asset);
  const horizon = useTerminal((s) => s.horizon);
  const watch = useTerminal((s) => s.watch);
  const alert = useTerminal((s) => s.prediction?.alerts[horizon]);
  const lastSettle = useTerminal((s) => s.lastSettle);
  const blocked = useTerminal((s) => s.prediction?.blocked);

  const span = watch ? watch.t1 - watch.t0 : 1;
  const progress = watch ? Math.min(1, Math.max(0, (now - watch.t0) / span)) : 0;
  const remain = watch ? watch.t1 - now : 0;
  const action = alert?.action ?? "wait";
  const tone = action === "buy" ? "bid" : action === "sell" ? "ask" : undefined;
  const freshSettle = lastSettle && now - lastSettle.t1 < 12_000;

  return (
    <div className="min-w-0 border-b border-border bg-surface">
      <div className="flex min-w-0 flex-col gap-1.5 px-4 py-2 md:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5">
          <div
            className={cn(
              "flex h-11 min-w-20 items-center justify-center rounded-md px-3 text-sm font-semibold sm:h-9",
              action === "buy" && "bg-bid text-accent-fg",
              action === "sell" && "bg-ask text-accent-fg",
              action === "wait" && "bg-warn text-accent-fg",
            )}
          >
            {actionLabel(action)}
          </div>
          <div className="flex min-w-0 items-baseline gap-2" dir="ltr">
            <span
              className={cn(
                "font-mono text-lg tabular tracking-tight sm:text-xl",
                tone === "bid" && "text-bid",
                tone === "ask" && "text-ask",
                !tone && "text-fg",
              )}
            >
              {alert ? formatPrice(alert.target, asset) : "—"}
            </span>
            <span className={cn("font-mono text-sm tabular", (alert?.movePct ?? 0) >= 0 ? "text-bid" : "text-ask")}>
              {alert ? formatPct(alert.movePct) : ""}
            </span>
            <span className="font-mono text-sm tabular text-muted">{alert ? `${alert.probability.toFixed(0)}%` : ""}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className={cn("size-1.5 rounded-full", blocked ? "bg-warn" : "live-dot bg-bid")} />
            <span className="text-sm text-fg">{horizonLabel(horizon)}</span>
            <span className="font-mono text-sm tabular text-muted" dir="ltr">
              {formatRemain(remain)}
            </span>
          </div>
          <div className="h-1 w-24 shrink-0 overflow-hidden rounded-full bg-elevated">
            <div className="h-1 rounded-full bg-accent" style={{ width: `${progress * 100}%` }} />
          </div>
          {alert && (
            <div className="shrink-0 font-mono text-2xs tabular text-muted" dir="ltr">
              {t("stop")} <span className="text-ask">{formatPrice(alert.stop, asset)}</span>
              <span className="mx-1.5 text-subtle">·</span>
              {t("rr")} <span className="text-fg">{alert.rr.toFixed(1)}</span>
            </div>
          )}
        </div>
        {alert && <p className="min-w-0 text-xs text-muted">{explain(lang, alert, horizonLabel(horizon))}</p>}
        {freshSettle && lastSettle && (
          <p className={cn("font-mono text-2xs tabular", lastSettle.dirHit ? "text-bid" : "text-ask")} dir="ltr">
            {horizonLabel(lastSettle.horizon)} {t("expired")} · {t("predicted")} {formatPrice(lastSettle.p50, lastSettle.asset)} ·{" "}
            {t("printed")} {formatPrice(lastSettle.close, lastSettle.asset)} · {lastSettle.dirHit ? t("hit") : t("miss")}{" "}
            {formatBps(lastSettle.realizedBps)}
          </p>
        )}
      </div>
    </div>
  );
}
