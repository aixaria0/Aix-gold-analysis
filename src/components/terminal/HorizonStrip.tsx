import { HORIZON_SHORT, HORIZONS } from "@/lib/engine/types";
import { useI18n } from "@/lib/i18n";
import { useTerminal } from "@/lib/store";
import { cn, formatPct, formatPrice } from "@/lib/utils";

export function HorizonStrip() {
  const { t, action, horizon } = useI18n();
  const activeH = useTerminal((s) => s.horizon);
  const setHorizon = useTerminal((s) => s.setHorizon);
  const prediction = useTerminal((s) => s.prediction);
  const asset = useTerminal((s) => s.asset);
  const consensus = prediction?.consensus;

  return (
    <div className="min-w-0 border-b border-border bg-bg">
      <div className="flex items-center justify-between gap-3 px-4 pt-2 md:px-5">
        <div className="text-2xs text-subtle">{t("allTf")}</div>
        {consensus && (
          <div className="font-mono text-micro tabular text-muted" dir="ltr">
            <span className="text-bid">{consensus.buy}</span>
            <span className="mx-1 text-subtle">/</span>
            <span className="text-ask">{consensus.sell}</span>
            <span className="mx-1 text-subtle">/</span>
            <span>{consensus.wait}</span>
          </div>
        )}
      </div>
      <div className="flex min-w-0 gap-1 overflow-x-auto px-4 py-2 md:px-5">
        {HORIZONS.map((h) => {
          const alert = prediction?.alerts[h];
          const on = activeH === h;
          const a = alert?.action ?? "wait";
          return (
            <button
              key={h}
              type="button"
              onClick={() => setHorizon(h)}
              className={cn(
                "flex min-h-11 min-w-24 shrink-0 flex-col items-start justify-center rounded-md px-2.5 py-2 text-left",
                on ? "bg-elevated text-fg" : "text-muted",
              )}
            >
              <span className="font-mono text-micro text-subtle" dir="ltr">
                {HORIZON_SHORT[h]} · {horizon(h)}
              </span>
              <span
                className={cn(
                  "mt-0.5 text-xs font-semibold",
                  a === "buy" && "text-bid",
                  a === "sell" && "text-ask",
                  a === "wait" && "text-warn",
                )}
              >
                {action(a)}
              </span>
              <span className="font-mono text-2xs tabular text-fg" dir="ltr">
                {alert ? formatPrice(alert.target, asset) : "—"} {alert ? formatPct(alert.movePct) : ""}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
