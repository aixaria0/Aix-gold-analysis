import { useEffect, useMemo, useRef, useState } from "react";
import type { Asset, Candle, Horizon, HorizonAlert, StopHuntEvent, VolumeBin, WatchSession } from "@/lib/engine/types";
import { CHART_INTERVALS } from "@/lib/engine/types";
import { computeEmaSeries, computeVwap } from "@/lib/engine/indicators";
import { expectedAt } from "@/lib/engine/prediction";
import { useTerminal } from "@/lib/store";
import { useNow } from "@/lib/use-now";
import { useI18n } from "@/lib/i18n";
import { cn, formatPct, formatPrice } from "@/lib/utils";
import type { PredictionSnapshot } from "@/lib/engine/types";

export function PriceChart() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 720, h: 320 });
  const [hover, setHover] = useState<number | null>(null);
  const asset = useTerminal((s) => s.asset);
  const interval = useTerminal((s) => s.interval);
  const setInterval = useTerminal((s) => s.setInterval);
  const candles = useTerminal((s) => s.candles[asset]);
  const historyPending = useTerminal((s) => s.historyPending);
  const prediction = useTerminal((s) => s.prediction);
  const horizon = useTerminal((s) => s.horizon);
  const hunt = useTerminal((s) => s.huntEvents);
  const watch = useTerminal((s) => s.watch);
  const now = useNow(200);
  const alert = useTerminal((s) => s.prediction?.alerts[horizon] ?? null);
  const { t, action } = useI18n();

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (!r) return;
      setSize({ w: Math.max(320, Math.floor(r.width)), h: Math.max(240, Math.floor(r.height)) });
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(
    () => buildGeometry(size.w, size.h, candles, prediction, horizon, hunt, watch, alert),
    [size, candles, prediction, horizon, hunt, watch, alert],
  );

  return (
    <section dir="ltr" className="chart-stage relative flex min-w-0 flex-col border-b border-border bg-bg">
      <div className="flex min-w-0 flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center sm:justify-between md:px-5">
        <div className="text-xs text-subtle">{t("chart")}</div>
        <div className="flex min-w-0 overflow-x-auto rounded-sm bg-surface p-0.5">
          {CHART_INTERVALS.map((iv) => (
            <button
              key={iv}
              type="button"
              aria-pressed={interval === iv}
              onClick={() => setInterval(iv)}
              className={cn(
                "h-11 shrink-0 rounded-xs px-2.5 font-mono text-micro uppercase tracking-wide sm:h-8",
                interval === iv ? "bg-elevated text-fg" : "text-muted hover:text-fg",
              )}
            >
              {iv}
            </button>
          ))}
        </div>
      </div>
      <div ref={wrapRef} className="relative min-h-64 min-w-0 flex-1 overflow-hidden">
        {candles.length < 2 ? (
          <div className="absolute inset-0 flex items-end gap-1 px-14 pb-10">
            {Array.from({ length: 28 }, (_, i) => (
              <div
                key={i}
                className="flex-1 rounded-xs bg-elevated"
                style={{ height: `${28 + ((i * 37) % 52)}%` }}
              />
            ))}
            <div className="absolute inset-0 flex items-center justify-center text-sm text-muted">
              {t(historyPending ? "loadingChart" : "historyUnavailable")}
            </div>
          </div>
        ) : (
          <svg
            width={size.w}
            height={size.h}
            viewBox={`0 0 ${size.w} ${size.h}`}
            className="absolute inset-0 size-full"
            role="img"
            aria-label={`${asset} candlestick chart`}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const x = e.clientX - rect.left;
              if (!geo) return;
              const i = Math.round(((x - geo.padL) / geo.plotW) * (geo.vis.length - 1));
              setHover(Math.max(0, Math.min(geo.vis.length - 1, i)));
            }}
            onPointerLeave={() => setHover(null)}
          >
            {geo && (
              <ChartBody
                geo={geo}
                asset={asset}
                hover={hover}
                horizon={horizon}
                watch={watch}
                now={now}
                alert={alert}
                labels={{
                  entry: t("entry"),
                  stop: t("stop"),
                  target: t("target"),
                  action: alert ? action(alert.action) : "",
                }}
              />
            )}
          </svg>
        )}
      </div>
    </section>
  );
}

interface Geo {
  padL: number;
  padR: number;
  padT: number;
  plotW: number;
  plotH: number;
  futureW: number;
  volH: number;
  vis: Candle[];
  ema20: number[];
  ema50: number[];
  vwap: number;
  min: number;
  max: number;
  y: (p: number) => number;
  x: (i: number) => number;
  candleW: number;
  forecast: { p10: number; p50: number; p90: number } | null;
  hunt: StopHuntEvent | null;
  profile: VolumeBin[];
  last: Candle;
  paths: number[][];
}

function buildGeometry(
  w: number,
  h: number,
  candles: Candle[],
  prediction: PredictionSnapshot | null,
  horizon: Horizon,
  hunt: StopHuntEvent[],
  watch: WatchSession | null,
  alert: HorizonAlert | null,
): Geo | null {
  if (candles.length < 2 || w < 40 || h < 40) return null;
  const padL = 64;
  const padR = 8;
  const padT = 16;
  const volH = 36;
  const padB = 16;
  const futureW = Math.round((w - padL - padR) * 0.14);
  const plotW = w - padL - padR - futureW;
  const plotH = h - padT - padB - volH;
  const vis = candles.slice(-120);
  const closes = vis.map((c) => c.close);
  const ema20 = computeEmaSeries(closes, 20);
  const ema50 = computeEmaSeries(closes, 50);
  const vwap = computeVwap(vis);
  const forecast = prediction?.horizons[horizon] ?? null;
  const highs = vis.map((c) => c.high);
  const lows = vis.map((c) => c.low);
  if (forecast) {
    highs.push(forecast.p90);
    lows.push(forecast.p10);
  }
  if (watch) {
    highs.push(watch.p90, watch.spot0);
    lows.push(watch.p10, watch.spot0);
  }
  if (alert) {
    highs.push(alert.target, alert.stop);
    lows.push(alert.target, alert.stop);
  }
  const paths = prediction?.paths ?? [];
  for (const p of paths) {
    for (const v of p) {
      highs.push(v);
      lows.push(v);
    }
  }
  let min = Math.min(...lows);
  let max = Math.max(...highs);
  const pad = (max - min) * 0.08 || min * 0.002;
  min -= pad;
  max += pad;
  const y = (p: number) => padT + ((max - p) / (max - min)) * plotH;
  const x = (i: number) => padL + (i / Math.max(1, vis.length - 1)) * plotW;
  const candleW = Math.max(2, (plotW / vis.length) * 0.62);
  const lastHunt = hunt[0] && Date.now() - hunt[0].at < 40_000 ? hunt[0] : null;
  return {
    padL,
    padR,
    padT,
    plotW,
    plotH,
    futureW,
    volH,
    vis,
    ema20,
    ema50,
    vwap,
    min,
    max,
    y,
    x,
    candleW,
    forecast: forecast ? { p10: forecast.p10, p50: forecast.p50, p90: forecast.p90 } : null,
    hunt: lastHunt,
    profile: prediction?.profile ?? [],
    last: vis[vis.length - 1]!,
    paths,
  };
}

function ChartBody({
  geo,
  asset,
  hover,
  horizon,
  watch,
  now,
  alert,
  labels,
}: {
  geo: Geo;
  asset: Asset;
  hover: number | null;
  horizon: Horizon;
  watch: WatchSession | null;
  now: number;
  alert: HorizonAlert | null;
  labels: { entry: string; stop: string; target: string; action: string };
}) {
  const w = geo.padL + geo.plotW + geo.futureW + geo.padR;
  const ticks = 4;
  const maxVol = Math.max(...geo.vis.map((c) => c.volume), 1);
  const volTop = geo.padT + geo.plotH + 8;
  const hoverC = hover !== null ? geo.vis[hover] : null;
  const lastY = geo.y(geo.last.close);
  const upLast = geo.last.close >= geo.last.open;

  const emaPath = (series: number[]) =>
    series
      .map((v, i) => `${i === 0 ? "M" : "L"}${geo.x(i).toFixed(1)},${geo.y(v).toFixed(1)}`)
      .join(" ");

  const x0 = geo.x(geo.vis.length - 1);
  const x1 = w - geo.padR;
  const fan =
    geo.forecast &&
    `M${x0},${geo.y(geo.last.close)} L${x1},${geo.y(geo.forecast.p90)} L${x1},${geo.y(geo.forecast.p10)} Z`;
  const fanUp = geo.forecast ? (alert ? alert.target >= geo.last.close : geo.forecast.p50 >= geo.last.close) : true;
  const dest = alert?.target ?? geo.forecast?.p50 ?? geo.last.close;
  const pathD = geo.paths.map((p) =>
    p
      .map((v, i) => {
        const x = x0 + (i / Math.max(1, p.length - 1)) * (x1 - x0);
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${geo.y(v).toFixed(1)}`;
      })
      .join(" "),
  );
  const progress =
    watch && watch.t1 > watch.t0 ? Math.min(1, Math.max(0, (now - watch.t0) / (watch.t1 - watch.t0))) : 0;
  const playX = x0 + progress * (x1 - x0);
  const playY = watch ? geo.y(expectedAt(watch.spot0, watch.p50, progress)) : geo.y(geo.last.close);
  const actualD =
    watch && watch.samples.length > 1
      ? watch.samples
          .map((s, i) => {
            const t = Math.min(1, Math.max(0, (s.t - watch.t0) / Math.max(1, watch.t1 - watch.t0)));
            const x = x0 + t * (x1 - x0);
            return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${geo.y(s.price).toFixed(1)}`;
          })
          .join(" ")
      : "";

  return (
    <g>
      {Array.from({ length: ticks + 1 }, (_, i) => {
        const p = geo.min + ((geo.max - geo.min) * i) / ticks;
        const yy = geo.y(p);
        return (
          <g key={i}>
            <line x1={geo.padL} y1={yy} x2={w - geo.padR} y2={yy} className="stroke-border" strokeWidth="1" />
            <text
              x={geo.padL - 8}
              y={yy + 3}
              textAnchor="end"
              className="fill-muted"
              fontSize="10"
              fontFamily="IBM Plex Mono, ui-monospace, monospace"
            >
              {formatAxis(p)}
            </text>
          </g>
        );
      })}

      {geo.profile.map((bin) => {
        const yy = geo.y(bin.price);
        const width = bin.share * 48;
        return (
          <rect
            key={bin.price}
            x={geo.padL + geo.plotW - width}
            y={yy - 3}
            width={width}
            height={6}
            className={bin.poc ? "fill-accent/35" : "fill-fg/10"}
          />
        );
      })}

      {geo.vis.map((c, i) => {
        const cx = geo.x(i);
        const vh = (c.volume / maxVol) * (geo.volH - 10);
        return (
          <rect
            key={`v-${c.time}`}
            x={cx - geo.candleW / 2}
            y={volTop + (geo.volH - 10) - vh}
            width={geo.candleW}
            height={Math.max(1, vh)}
            className={c.close >= c.open ? "fill-bid/35" : "fill-ask/35"}
          />
        );
      })}

      {geo.vis.map((c, i) => {
        const cx = geo.x(i);
        const up = c.close >= c.open;
        const top = geo.y(Math.max(c.open, c.close));
        const bot = geo.y(Math.min(c.open, c.close));
        return (
          <g key={c.time} className={up ? "stroke-bid fill-bid" : "stroke-ask fill-ask"}>
            <line x1={cx} y1={geo.y(c.high)} x2={cx} y2={geo.y(c.low)} strokeWidth="1" />
            <rect x={cx - geo.candleW / 2} y={top} width={geo.candleW} height={Math.max(1, bot - top)} />
          </g>
        );
      })}

      <path d={emaPath(geo.ema50)} fill="none" className="stroke-muted" strokeWidth="1.1" opacity="0.7" />
      <path d={emaPath(geo.ema20)} fill="none" className="stroke-accent" strokeWidth="1.3" opacity="0.85" />
      <line
        x1={geo.padL}
        y1={geo.y(geo.vwap)}
        x2={geo.padL + geo.plotW}
        y2={geo.y(geo.vwap)}
        className="stroke-accent"
        strokeWidth="1"
        strokeDasharray="3 4"
        opacity="0.55"
      />

      {fan && (
        <g>
          <path d={fan} className={fanUp ? "fill-bid/15" : "fill-ask/15"} />
          {pathD.map((d, i) => (
            <path
              key={i}
              d={d}
              fill="none"
              className="stroke-muted"
              strokeWidth="1"
              opacity={0.18 + (i % 5) * 0.04}
            />
          ))}
          <line
            x1={x0}
            y1={geo.y(geo.last.close)}
            x2={x1}
            y2={geo.y(dest)}
            className={fanUp ? "stroke-bid" : "stroke-ask"}
            strokeWidth="1.6"
            strokeDasharray="5 4"
          />
          {actualD && <path d={actualD} fill="none" className="stroke-fg" strokeWidth="1.5" />}
          <line
            x1={geo.padL}
            y1={lastY}
            x2={x1}
            y2={lastY}
            className="stroke-fg"
            strokeWidth="1"
            strokeDasharray="2 4"
            opacity="0.55"
          />
          {alert && (
            <line
              x1={geo.padL}
              y1={geo.y(alert.stop)}
              x2={x1}
              y2={geo.y(alert.stop)}
              className="stroke-ask"
              strokeWidth="1.6"
              strokeDasharray="4 3"
            />
          )}
          {alert && (
            <line
              x1={geo.padL}
              y1={geo.y(alert.target)}
              x2={x1}
              y2={geo.y(alert.target)}
              className={alert.action === "sell" ? "stroke-ask" : "stroke-bid"}
              strokeWidth="1.6"
            />
          )}
          <line
            x1={playX}
            y1={geo.padT}
            x2={playX}
            y2={geo.padT + geo.plotH}
            className="stroke-accent"
            strokeWidth="1"
            opacity="0.35"
          />
          <circle cx={playX} cy={playY} r="3.5" className={fanUp ? "fill-bid" : "fill-ask"} />
          <ChartTag
            x={geo.padL + 8}
            y={lastY}
            text={`${labels.entry}  ${formatPrice(geo.last.close, asset)}`}
            fillClass="fill-fg"
          />
          {alert && (
            <ChartTag
              x={geo.padL + 8}
              y={geo.y(alert.stop)}
              text={`${labels.stop}  ${formatPrice(alert.stop, asset)}`}
              fillClass="fill-ask"
              below
            />
          )}
          <ChartTag
            x={w - geo.padR - 8}
            y={geo.y(dest)}
            text={
              alert
                ? `${labels.action}  ${labels.target}  ${formatPrice(alert.target, asset)}  ${formatPct(alert.movePct)}`
                : `P50 ${horizon}`
            }
            fillClass={fanUp ? "fill-bid" : "fill-ask"}
            anchor="end"
          />
        </g>
      )}

      {geo.hunt && (
        <g>
          <line
            x1={geo.padL}
            y1={geo.y(geo.hunt.sweptPrice)}
            x2={geo.padL + geo.plotW}
            y2={geo.y(geo.hunt.sweptPrice)}
            className="stroke-ask"
            strokeWidth="1"
            strokeDasharray="2 3"
            opacity="0.75"
          />
          <text
            x={geo.padL + 6}
            y={geo.y(geo.hunt.sweptPrice) - 6}
            className="fill-ask"
            fontSize="10"
            fontFamily="IBM Plex Sans, system-ui, sans-serif"
          >
            sweep
          </text>
        </g>
      )}

      <line
        x1={geo.padL}
        y1={lastY}
        x2={geo.padL + geo.plotW}
        y2={lastY}
        className="stroke-fg"
        strokeWidth="1"
        opacity="0.18"
      />
      <rect
        x={4}
        y={lastY - 8}
        width={48}
        height={16}
        rx="2"
        className={upLast ? "fill-bid" : "fill-ask"}
      />
      <text
        x={28}
        y={lastY + 3.5}
        textAnchor="middle"
        className="fill-accent-fg"
        fontSize="9"
        fontFamily="IBM Plex Mono, ui-monospace, monospace"
      >
        {formatAxis(geo.last.close)}
      </text>

      {hoverC && hover !== null && (
        <g>
          <line
            x1={geo.x(hover)}
            y1={geo.padT}
            x2={geo.x(hover)}
            y2={geo.padT + geo.plotH}
            className="stroke-fg"
            strokeWidth="1"
            opacity="0.25"
          />
          <rect
            x={Math.min(geo.x(hover) + 8, w - 148)}
            y={geo.padT + 6}
            width="132"
            height="58"
            rx="4"
            className="fill-elevated stroke-border"
            strokeWidth="1"
          />
          <text
            x={Math.min(geo.x(hover) + 16, w - 140)}
            y={geo.padT + 22}
            className="fill-muted"
            fontSize="10"
            fontFamily="IBM Plex Mono, ui-monospace, monospace"
          >
            {new Date(hoverC.time).toUTCString().slice(17, 22)} UTC
          </text>
          <text
            x={Math.min(geo.x(hover) + 16, w - 140)}
            y={geo.padT + 38}
            className="fill-fg"
            fontSize="10"
            fontFamily="IBM Plex Mono, ui-monospace, monospace"
          >
            O {formatPrice(hoverC.open, asset)}  C {formatPrice(hoverC.close, asset)}
          </text>
          <text
            x={Math.min(geo.x(hover) + 16, w - 140)}
            y={geo.padT + 52}
            className="fill-muted"
            fontSize="10"
            fontFamily="IBM Plex Mono, ui-monospace, monospace"
          >
            H {formatPrice(hoverC.high, asset)}  L {formatPrice(hoverC.low, asset)}
          </text>
        </g>
      )}
    </g>
  );
}

function ChartTag({
  x,
  y,
  text,
  fillClass,
  below,
  anchor = "start",
}: {
  x: number;
  y: number;
  text: string;
  fillClass: string;
  below?: boolean;
  anchor?: "start" | "end";
}) {
  return (
    <text
      x={x}
      y={below ? y + 16 : y - 8}
      textAnchor={anchor}
      className={fillClass}
      fontSize="12"
      fontFamily="Vazirmatn, IBM Plex Sans, sans-serif"
    >
      {text}
    </text>
  );
}

function formatAxis(p: number) {
  if (p >= 1000) return p.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return p.toFixed(2);
}
