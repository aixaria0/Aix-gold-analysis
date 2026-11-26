import { HORIZONS } from "@/lib/engine/types";
import type { AlertAction } from "@/lib/engine/types";
import { explain, useI18n } from "@/lib/i18n";
import { useTerminal } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { cn, formatPrice, formatRemain } from "@/lib/utils";

export function TradeDeck() {
  const now = useNow(250);
  const { lang, t, action, horizon, regime } = useI18n();
  const asset = useTerminal((s) => s.asset);
  const h = useTerminal((s) => s.horizon);
  const setHorizon = useTerminal((s) => s.setHorizon);
  const spot = useTerminal((s) => s.prices[asset]);
  const alert = useTerminal((s) => s.prediction?.alerts[h]);
  const prediction = useTerminal((s) => s.prediction);
  const blocked = useTerminal((s) => s.prediction?.blocked);
  const regimeLabel = useTerminal((s) => s.prediction?.regimeLabel);
  const watch = useTerminal((s) => s.watch);
  const liveFeeds = useTerminal((s) => s.liveFeeds);
  const fx = useTerminal((s) => s.quotes.mt5);
  const act: AlertAction = alert?.action ?? "wait";
  const span = watch ? watch.t1 - watch.t0 : 1;
  const progress = watch ? Math.min(1, Math.max(0, (now - watch.t0) / span)) : 0;
  const remain = watch ? Math.max(0, watch.t1 - now) : 0;
  const round = spot ? Math.round(spot / 10) * 10 : 0;
  const stopDist = alert && spot ? alert.stop - spot : 0;
  const reward = alert && spot ? alert.target - spot : 0;
  const brokerOn = fx.price > 0 && now - fx.receivedAt < 20_000;

  return (
    <section className="border-b border-border bg-surface px-3 py-3 md:px-5">
      <div className="grid grid-cols-[6.4rem_minmax(0,1fr)] items-stretch gap-2">
        <div
          className={cn(
            "flex min-h-20 flex-col items-center justify-center rounded-lg px-2 py-2 text-center",
            act === "buy" && "bg-bid text-accent-fg",
            act === "sell" && "bg-ask text-accent-fg",
            act === "wait" && "bg-warn text-accent-fg",
          )}
        >
          <div className="text-2xl font-semibold tracking-tight sm:text-4xl">{action(act)}</div>
          <div className="mt-1 font-mono text-sm tabular opacity-80" dir="ltr">
            {alert ? `${alert.probability.toFixed(0)}%` : "—"}
          </div>
          <div className="mt-0.5 text-2xs opacity-80">{horizon(h)}</div>
        </div>

        <div className="grid min-w-0 grid-cols-3 gap-2">
          <Level label={t("entry")} value={spot ? formatPrice(spot, asset) : "—"} hint={t("now")} />
          <Level
            label={t("stop")}
            value={alert ? formatPrice(alert.stop, asset) : "—"}
            hint={alert && spot ? signedUsd(stopDist) : t("ifFlat")}
            tone="ask"
          />
          <Level
            label={t("target")}
            value={alert ? formatPrice(alert.target, asset) : "—"}
            hint={alert && spot ? `${signedUsd(reward)} · ${alert.rr.toFixed(1)}` : t("rr")}
            tone={act === "sell" ? "ask" : "bid"}
          />
        </div>
      </div>

      <div className="mt-3 flex min-w-0 gap-1 overflow-x-auto pb-1">
        {HORIZONS.map((id) => {
          const row = prediction?.alerts[id];
          const a = row?.action ?? "wait";
          const on = id === h;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setHorizon(id)}
              className={cn(
                "flex h-11 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm",
                on ? "bg-elevated text-fg" : "text-muted",
              )}
            >
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  a === "buy" && "bg-bid",
                  a === "sell" && "bg-ask",
                  a === "wait" && "bg-warn",
                )}
              />
              <span className="font-mono text-xs" dir="ltr">
                {id}
              </span>
              <span
                className={cn(
                  "text-xs font-medium",
                  a === "buy" && "text-bid",
                  a === "sell" && "text-ask",
                  a === "wait" && "text-warn",
                )}
              >
                {action(a)}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <span className={cn("size-1.5 rounded-full", !liveFeeds || blocked ? "bg-warn" : "live-dot bg-bid")} />
        <span className="min-w-0 text-fg line-clamp-2">{alert ? explain(lang, alert, horizon(h)) : t("waitingForQuotes")}</span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-2xs tabular text-subtle" dir="ltr">
        <span>{horizon(h)} · {formatRemain(remain)}</span>
        {regimeLabel ? <span>{regime(regimeLabel)}</span> : null}
        {round ? (
          <span>
            {t("round")} {formatPrice(round, asset)}
          </span>
        ) : null}
        {brokerOn && fx.bid && fx.ask ? (
          <span>
            {t("broker")} {formatPrice(fx.bid, asset)} / {formatPrice(fx.ask, asset)}
          </span>
        ) : null}
      </div>

      <div className="mt-2 h-1 overflow-hidden rounded-full bg-elevated">
        <div className="h-1 rounded-full bg-accent" style={{ width: `${progress * 100}%` }} />
      </div>
    </section>
  );
}

function signedUsd(value: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}$${Math.abs(value).toFixed(2)}`;
}

function Level({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  tone?: "bid" | "ask";
}) {
  return (
    <div className="min-w-0 rounded-md bg-bg px-2.5 py-2 md:px-3 md:py-3">
      <div className="truncate text-2xs text-subtle">{label}</div>
      <div
        className={cn(
          "mt-1 truncate font-mono text-base font-medium tabular tracking-tight sm:text-xl md:text-2xl",
          tone === "ask" && "text-ask",
          tone === "bid" && "text-bid",
          !tone && "text-fg",
        )}
        dir="ltr"
      >
        {value}
      </div>
      <div className="mt-0.5 truncate font-mono text-2xs tabular text-muted" dir="ltr">
        {hint}
      </div>
    </div>
  );
}
