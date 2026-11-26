import { EXCHANGE_LABEL } from "@/lib/engine/types";
import { useI18n } from "@/lib/i18n";
import { useTerminal } from "@/lib/store";
import { cn, formatPrice, formatQty, formatUsd } from "@/lib/utils";

export function Tape() {
  const { t } = useI18n();
  const asset = useTerminal((s) => s.asset);
  const trades = useTerminal((s) => s.trades);
  const flow = useTerminal((s) => s.flow);

  return (
    <section className="flex min-h-56 flex-col border-t border-border bg-bg lg:border-t-0 lg:border-l">
      <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <h2 className="text-2xs text-subtle">{t("tapeTitle")}</h2>
        <div className="flex gap-2 text-micro">
          <span className="text-bid">{(flow.buyRatio * 100).toFixed(0)}% buy</span>
          <span className={flow.cvd >= 0 ? "text-bid" : "text-ask"}>
            CVD {flow.cvd >= 0 ? "+" : ""}
            {formatUsd(flow.cvd).replace("$", "")}
          </span>
        </div>
      </div>
      <FlowBar />
      <div className="flex-1 overflow-auto">
        {trades.length === 0 && (
          <div className="px-4 py-6 text-sm text-muted">Waiting for venue prints…</div>
        )}
        {trades.slice(0, 40).map((t, i) => (
          <div
            key={`${t.exchangeId}-${t.sourceTimestamp}-${i}`}
            className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-2 px-4 py-1.5 font-mono text-2xs tabular"
          >
            <span
              className={cn(
                "w-10 text-micro uppercase tracking-wide",
                t.cohort === "mega"
                  ? "font-medium text-fg"
                  : t.cohort === "whale"
                    ? "text-fg"
                    : t.cohort === "mid"
                      ? "text-muted"
                      : "text-subtle",
              )}
            >
              {t.cohort === "mega" ? "mega" : t.cohort === "whale" ? "whale" : t.cohort === "mid" ? "desk" : "retail"}
            </span>
            <span className={t.side === "buy" ? "text-bid" : "text-ask"}>{formatPrice(t.price, asset)}</span>
            <span className="text-muted">{formatQty(t.quantity, asset)}</span>
            <span className="text-subtle">{EXCHANGE_LABEL[t.exchangeId].slice(0, 3)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function FlowBar() {
  const flow = useTerminal((s) => s.flow);
  const total = flow.retailNotional + flow.midNotional + flow.whaleNotional;
  const r = total ? (flow.retailNotional / total) * 100 : 33;
  const m = total ? (flow.midNotional / total) * 100 : 33;
  const w = total ? (flow.whaleNotional / total) * 100 : 34;
  return (
    <div className="px-4 py-2">
      <div className="flex h-1.5 overflow-hidden rounded-full bg-elevated">
        <div className="bg-subtle" style={{ width: `${r}%` }} />
        <div className="bg-muted" style={{ width: `${m}%` }} />
        <div className="bg-fg" style={{ width: `${w}%` }} />
      </div>
      <div className="mt-1.5 flex justify-between text-micro text-subtle">
        <span>Retail</span>
        <span>Desk</span>
        <span>Whale{flow.megaNotional > 0 ? " + mega" : ""}</span>
      </div>
    </div>
  );
}
