import { HORIZON_SHORT, HORIZONS } from "@/lib/engine/types";
import type { AlertAction, Asset, ExpiryBin } from "@/lib/engine/types";
import { driverContributions, expectedAt } from "@/lib/engine/prediction";
import { useTerminal } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { explain, useI18n } from "@/lib/i18n";

import { cn, formatBps, formatPct, formatPrice, formatRemain, formatUsd } from "@/lib/utils";

export function PredictionPanel() {
  const { lang, t, action: actionLabel, horizon: horizonLabel } = useI18n();
  const now = useNow(200);
  const asset = useTerminal((s) => s.asset);
  const horizon = useTerminal((s) => s.horizon);
  const spot = useTerminal((s) => s.prices[asset]);
  const prediction = useTerminal((s) => s.prediction);
  const calibration = useTerminal((s) => s.calibration);
  const watch = useTerminal((s) => s.watch);
  const tape = useTerminal((s) => s.forecastTape);
  const lastSettle = useTerminal((s) => s.lastSettle);
  const setHorizon = useTerminal((s) => s.setHorizon);
  const f = prediction?.horizons[horizon];
  const alert = prediction?.alerts[horizon];
  const cal = calibration[horizon];
  const up = (alert?.movePct ?? 0) >= 0;
  const hit = cal.samples > 0 ? (cal.directionHits / cal.samples) * 100 : null;
  const action = alert?.action ?? "wait";
  const actionTone = action === "buy" ? "bid" : action === "sell" ? "ask" : undefined;
  const bullish = action === "buy";
  const bearish = action === "sell";

  const span = watch ? watch.t1 - watch.t0 : 1;
  const progress = watch ? Math.min(1, Math.max(0, (now - watch.t0) / span)) : 0;
  const onPath = watch ? expectedAt(watch.spot0, watch.p50, progress) : 0;
  const errBps = onPath > 0 && spot ? ((spot - onPath) / onPath) * 10_000 : 0;
  const remain = watch ? Math.max(0, watch.t1 - now) : 0;
  const drivers = prediction ? driverContributions(horizon, prediction.breakdown) : [];
  const checkpoints = watch
    ? [0.25, 0.5, 0.75, 1].map((frac) => ({
        frac,
        label: frac === 1 ? "Expiry" : `${Math.round(frac * 100)}%`,
        price: expectedAt(watch.spot0, watch.p50, frac),
        due: now >= watch.t0 + span * frac,
      }))
    : [];

  return (
    <aside className="flex flex-col gap-4 border-b border-border bg-surface p-4 lg:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-micro uppercase tracking-label text-subtle">
            {actionLabel(action)} · {horizonLabel(horizon)}
          </div>
          <div className="mt-1 text-2xs text-subtle">{t("most")}</div>
          <div
            className={cn(
              "mt-0.5 font-mono text-3xl font-medium tabular tracking-tight",
              actionTone === "bid" ? "text-bid" : actionTone === "ask" ? "text-ask" : "text-fg",
            )}
          >
            {alert ? formatPrice(alert.target, asset) : "—"}
          </div>
          <div className="mt-1 flex items-baseline gap-3">
            <span className={cn("font-mono text-sm tabular", up ? "text-bid" : "text-ask")}>
              {alert ? formatPct(alert.movePct) : "—"}
            </span>
            <span className="text-2xs text-subtle">{t("fromNow")}</span>
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          {tape.length > 3 && <Spark values={tape} up={up} />}
          {prediction?.blocked ? (
            <span className="rounded-sm bg-warn/15 px-2 py-1 text-micro uppercase tracking-wide text-warn">
              {t("guarded")}
            </span>
          ) : (
            <span className="flex items-center gap-1.5 rounded-sm bg-bid/15 px-2 py-1 text-micro uppercase tracking-wide text-bid">
              <span className="live-dot size-1.5 rounded-full bg-bid" />
              {t("live")}
            </span>
          )}
          <div
            className={cn(
              "flex h-11 min-w-16 items-center justify-center rounded-md px-3 text-sm font-semibold uppercase tracking-wide",
              action === "buy" && "bg-bid text-accent-fg",
              action === "sell" && "bg-ask text-accent-fg",
              action === "wait" && "bg-elevated text-fg",
            )}
          >
            {actionLabel(action)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-md bg-elevated px-3 py-2">
          <div className="text-2xs text-subtle">{t("sideOdds")}</div>
          <div
            className={cn(
              "mt-1 font-mono text-2xl tabular",
              action === "buy" && "text-bid",
              action === "sell" && "text-ask",
              action === "wait" && "text-fg",
            )}
          >
            {alert ? `${alert.probability.toFixed(0)}%` : "—"}
          </div>
        </div>
        <div className="rounded-md bg-elevated px-3 py-2">
          <div className="text-2xs text-subtle">{t("nearMass")}</div>
          <div className="mt-1 font-mono text-2xl tabular text-fg">
            {alert ? `${alert.hitProbability.toFixed(0)}%` : "—"}
          </div>
        </div>
      </div>

      {prediction && prediction.expiryBins.length > 0 && (
        <DensityStrip bins={prediction.expiryBins} asset={asset} action={action} />
      )}

      {prediction && (
        <div>
          <div className="mb-2 text-2xs text-subtle">{t("allTf")}</div>
          <div className="flex flex-col gap-0.5">
            {HORIZONS.map((h) => {
              const row = prediction.alerts[h];
              const on = h === horizon;
              const a = row?.action ?? "wait";
              return (
                <button
                  key={h}
                  type="button"
                  onClick={() => setHorizon(h)}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-sm px-2 text-left sm:min-h-8",
                    on ? "bg-elevated" : "hover:bg-bg",
                  )}
                >
                  <span className="w-8 shrink-0 font-mono text-micro uppercase tabular text-subtle">
                    {HORIZON_SHORT[h]}
                  </span>
                  <span
                    className={cn(
                      "w-10 shrink-0 text-2xs font-semibold uppercase tracking-wide",
                      a === "buy" && "text-bid",
                      a === "sell" && "text-ask",
                      a === "wait" && "text-muted",
                    )}
                  >
                    {actionLabel(a)}
                  </span>
                  <span className="min-w-0 flex-1 font-mono text-2xs tabular text-fg">
                    {row ? formatPrice(row.target, asset) : "—"}
                  </span>
                  <span
                    className={cn(
                      "w-14 shrink-0 text-right font-mono text-micro tabular",
                      (row?.movePct ?? 0) >= 0 ? "text-bid" : "text-ask",
                    )}
                  >
                    {row ? formatPct(row.movePct) : "—"}
                  </span>
                  <span
                    className={cn(
                      "w-10 shrink-0 text-right font-mono text-2xs tabular",
                      a === "buy" && "text-bid",
                      a === "sell" && "text-ask",
                      a === "wait" && "text-muted",
                    )}
                  >
                    {row ? `${row.probability.toFixed(0)}%` : "—"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Stat label={t("medianPath")} value={alert ? formatPrice(alert.median, asset) : "—"} />
        <Stat label={t("stop")} value={alert ? formatPrice(alert.stop, asset) : "—"} tone="ask" />
        <Stat label={t("entry")} value={spot ? formatPrice(spot, asset) : "—"} />
        <Stat label={t("rr")} value={alert ? alert.rr.toFixed(2) : "—"} />
      </div>

      {alert && <p className="text-pretty text-xs leading-relaxed text-muted">{explain(lang, alert, horizonLabel(horizon))}</p>}

      {lastSettle && lastSettle.horizon === horizon && (
        <div className={cn("rounded-md px-3 py-2", lastSettle.dirHit ? "bg-bid/10" : "bg-ask/10")}>
          <div className="text-2xs text-subtle">{t("lastExpiry")}</div>
          <div className={cn("mt-1 font-mono text-sm tabular", lastSettle.dirHit ? "text-bid" : "text-ask")}>
            {t("predicted")} {formatPrice(lastSettle.p50, asset)} · {t("printed")} {formatPrice(lastSettle.close, asset)} ·{" "}
            {lastSettle.dirHit ? t("hit") : t("miss")}
          </div>
        </div>
      )}

      <div>
        <div className="mb-1.5 flex justify-between font-mono text-micro tabular text-muted">
          <span>{formatRemain(remain)} {t("left")}</span>
          <span>{Math.round(progress * 100)}% {t("elapsed")}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-elevated">
          <div
            className="h-1.5 rounded-full bg-accent transition-[width] duration-200 ease-out"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      </div>

      {f && watch && (
        <RangeBar
          p10={watch.p10}
          p50={watch.p50}
          p90={watch.p90}
          spot={spot}
          onPath={onPath}
          asset={asset}
        />
      )}

      <div className="grid grid-cols-3 gap-2">
        <Stat label={t("actual")} value={spot ? formatPrice(spot, asset) : "—"} />
        <Stat label={t("onPath")} value={onPath ? formatPrice(onPath, asset) : "—"} />
        <Stat
          label={t("tracking")}
          value={onPath ? formatBps(errBps) : "—"}
          tone={errBps >= 0 ? "bid" : "ask"}
        />
      </div>

      {prediction?.narrative && (
        <p className="text-pretty text-xs leading-relaxed text-muted">
          {lang === "fa" && alert ? explain(lang, alert, horizonLabel(horizon)) : prediction.narrative}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Stat label={t("upProb")} value={f ? `${f.bullProbability.toFixed(1)}%` : "—"} />
        <Stat label={t("confidence")} value={f ? `${f.confidence.toFixed(0)}` : "—"} />
        <Stat label={t("band")} value={f ? formatUsd(f.sigmaUsd).replace("$", "") : "—"} />
        <Stat label={t("hitRate")} value={hit !== null ? `${hit.toFixed(0)}% · ${cal.samples}` : t("warming")} />
      </div>

      <div className="rounded-md bg-elevated px-3 py-3">
        <div className="flex items-center justify-between">
          <span className="text-2xs text-subtle">{t("stance")}</span>
          <span className={cn("text-sm font-medium", bullish ? "text-bid" : bearish ? "text-ask" : "text-fg")}>
            {actionLabel(action)}
          </span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-bg">
          <div
            className={cn("h-1.5 rounded-full", bullish ? "bg-bid" : bearish ? "bg-ask" : "bg-muted")}
            style={{ width: `${prediction ? Math.min(100, prediction.conviction) : 0}%` }}
          />
        </div>
        <div className="mt-1.5 flex justify-between font-mono text-micro tabular text-subtle">
          <span>Conviction {prediction ? prediction.conviction.toFixed(0) : "—"}</span>
          <span>{prediction?.regimeLabel ?? "—"}</span>
        </div>
      </div>

      {checkpoints.length > 0 && (
        <div>
          <div className="mb-2 text-micro uppercase tracking-label text-subtle">Path checkpoints</div>
          <div className="grid grid-cols-4 gap-1">
            {checkpoints.map((c) => (
              <div key={c.frac} className={cn("rounded-sm px-2 py-2", c.due ? "bg-elevated" : "bg-bg")}>
                <div className="text-micro uppercase tracking-wide text-subtle">{c.label}</div>
                <div className="mt-1 font-mono text-2xs tabular text-fg">{formatPrice(c.price, asset)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {prediction && f && (
        <div className="grid grid-cols-2 gap-2">
          <Stat label="Invalidation" value={formatPrice(prediction.invalidation, asset)} />
          <Stat label="Opened at" value={watch ? formatPrice(watch.spot0, asset) : "—"} />
        </div>
      )}

      {prediction && <Breakdown rows={drivers} b={prediction.breakdown} />}

      <p className="text-pretty text-micro leading-relaxed text-subtle">
        Buy, sell, or wait is scored for every timeframe. The price is the most possible print at expiry. Probability is
        the chance that side prints. Mass is the share of paths that expire near this price.
      </p>
    </aside>
  );
}

function DensityStrip({
  bins,
  asset,
  action,
}: {
  bins: ExpiryBin[];
  asset: Asset;
  action: AlertAction;
}) {
  const mode = bins.find((b) => b.mode);
  const first = bins[0];
  const last = bins[bins.length - 1];
  return (
    <div>
      <div className="mb-1.5 flex justify-between text-micro uppercase tracking-wide text-subtle">
        <span>Possible prices at expiry</span>
        <span className="font-mono tabular text-muted">{mode ? formatPrice(mode.price, asset) : ""}</span>
      </div>
      <div className="flex h-14 items-end gap-px rounded-md bg-bg px-1 pt-2 pb-1">
        {bins.map((bin, i) => (
          <div
            key={`${bin.price}-${i}`}
            className={cn(
              "min-w-0 flex-1 rounded-xs",
              bin.mode ? (action === "sell" ? "bg-ask" : action === "buy" ? "bg-bid" : "bg-accent") : "bg-muted/45",
            )}
            style={{ height: `${Math.max(8, bin.share * 100)}%` }}
            title={formatPrice(bin.price, asset)}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between font-mono text-micro tabular text-subtle">
        <span>{first ? formatPrice(first.price, asset) : ""}</span>
        <span>most possible</span>
        <span>{last ? formatPrice(last.price, asset) : ""}</span>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "bid" | "ask";
}) {
  return (
    <div className="rounded-md bg-elevated px-3 py-2">
      <div className="text-micro uppercase tracking-wide text-subtle">{label}</div>
      <div
        className={cn(
          "mt-1 font-mono text-sm tabular text-fg",
          tone === "bid" && "text-bid",
          tone === "ask" && "text-ask",
        )}
      >
        {value}
      </div>
    </div>
  );
}

function RangeBar({
  p10,
  p50,
  p90,
  spot,
  onPath,
  asset,
}: {
  p10: number;
  p50: number;
  p90: number;
  spot: number;
  onPath: number;
  asset: Asset;
}) {
  const lo = Math.min(p10, spot, onPath);
  const hi = Math.max(p90, spot, onPath);
  const span = hi - lo || 1;
  const pos = (v: number) => `${((v - lo) / span) * 100}%`;
  return (
    <div>
      <div className="mb-1.5 flex justify-between font-mono text-micro tabular text-muted">
        <span>{formatPrice(p10, asset)}</span>
        <span>{formatPrice(p90, asset)}</span>
      </div>
      <div className="relative h-2 rounded-full bg-elevated">
        <div
          className="absolute top-0 h-2 rounded-full bg-accent/40"
          style={{ left: pos(p10), width: `calc(${pos(p90)} - ${pos(p10)})` }}
        />
        <div
          className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-fg"
          style={{ left: pos(p50) }}
        />
        <div className="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent" style={{ left: pos(onPath) }} />
        <div className="absolute top-1/2 h-3 w-px -translate-y-1/2 bg-muted" style={{ left: pos(spot) }} />
      </div>
      <div className="mt-1.5 flex justify-between text-micro text-subtle">
        <span>P10</span>
        <span>now / path</span>
        <span>P90</span>
      </div>
    </div>
  );
}

function Breakdown({
  rows,
  b,
}: {
  rows: Array<{ label: string; score: number; bps: number }>;
  b: { spoofPenalty: number; huntPenalty: number };
}) {
  const { t, driver } = useI18n();
  return (
    <div className="flex flex-col gap-2">
      <div className="text-2xs text-subtle">{t("drivers")}</div>
      {rows.map((row) => (
        <div key={row.label} className="flex items-center gap-3">
          <span className="w-24 shrink-0 text-2xs text-muted">{driver(row.label)}</span>
          <div className="relative h-1.5 flex-1 rounded-full bg-elevated">
            <div className="absolute top-0 left-1/2 h-1.5 w-px bg-border" />
            <div
              className={cn("absolute top-0 h-1.5 rounded-full", row.score >= 0 ? "bg-bid" : "bg-ask")}
              style={
                row.score >= 0
                  ? { left: "50%", width: `${Math.min(50, Math.abs(row.score) * 50)}%` }
                  : { right: "50%", width: `${Math.min(50, Math.abs(row.score) * 50)}%` }
              }
            />
          </div>
          <span className={cn("w-16 shrink-0 text-right font-mono text-micro tabular", row.bps >= 0 ? "text-bid" : "text-ask")}>
            {formatBps(row.bps)}
          </span>
        </div>
      ))}
      {(b.spoofPenalty > 0.08 || b.huntPenalty > 0.08) && (
        <div className="text-micro text-warn">
          Book walls discounted{b.huntPenalty > 0.08 ? " · sweep in play" : ""}
        </div>
      )}
    </div>
  );
}

function Spark({ values, up }: { values: number[]; up: boolean }) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const d = values
    .map((v, i) => {
      const x = (i / Math.max(1, values.length - 1)) * 64;
      const y = 16 - ((v - min) / span) * 16;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg viewBox="0 0 64 16" className="h-4 w-14" aria-hidden="true">
      <path d={d} fill="none" className={up ? "stroke-bid" : "stroke-ask"} strokeWidth="1.3" />
    </svg>
  );
}
