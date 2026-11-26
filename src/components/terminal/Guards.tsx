import { Shield, Waves } from "lucide-react";
import { EXCHANGE_LABEL } from "@/lib/engine/types";
import { useI18n } from "@/lib/i18n";
import { useTerminal } from "@/lib/store";
import { formatPrice, formatUsd } from "@/lib/utils";

export function Guards() {
  const { t } = useI18n();
  const asset = useTerminal((s) => s.asset);
  const spoof = useTerminal((s) => s.spoofEvents);
  const hunt = useTerminal((s) => s.huntEvents);
  const flow = useTerminal((s) => s.flow);
  const absorption = useTerminal((s) => s.prediction?.absorption);
  const whaleBias = flow.whaleNotional ? (flow.whaleBuy - flow.whaleSell) / flow.whaleNotional : 0;

  return (
    <section className="flex min-h-56 flex-col border-t border-border bg-surface lg:border-t-0 lg:border-l">
      <div className="flex items-center gap-2 border-b border-border px-4 py-2">
        <Shield className="size-3.5 text-muted" />
        <h2 className="text-2xs text-subtle">{t("spoof")}</h2>
      </div>
      <div className="grid grid-cols-2 gap-px bg-border">
        <div className="bg-surface px-4 py-3">
          <div className="text-micro uppercase tracking-wide text-subtle">Fake walls</div>
          <div className="mt-1 font-mono text-lg tabular text-fg">{spoof.length}</div>
          <div className="text-micro text-muted">last 30s, pulled size</div>
        </div>
        <div className="bg-surface px-4 py-3">
          <div className="text-micro uppercase tracking-wide text-subtle">Whale bias</div>
          <div className={`mt-1 font-mono text-lg tabular ${whaleBias >= 0 ? "text-bid" : "text-ask"}`}>
            {whaleBias >= 0 ? "+" : ""}
            {(whaleBias * 100).toFixed(0)}%
          </div>
          <div className="text-micro text-muted">buy vs sell, large prints</div>
        </div>
      </div>
      <div className="flex-1 overflow-auto">
        {absorption && (
          <div className="border-b border-border px-4 py-3">
            <div className="text-2xs text-fg">
              Absorption · {absorption.side} {formatUsd(absorption.notional)} moved {absorption.bps.toFixed(1)} bps
            </div>
            <div className="text-micro text-muted">Large size, little displacement — ice in the book</div>
          </div>
        )}
        {hunt[0] && (
          <div className="flex items-start gap-2 border-b border-border px-4 py-3">
            <Waves className="mt-0.5 size-3.5 text-ask" />
            <div>
              <div className="text-2xs text-fg">
                Liquidity sweep {hunt[0].kind === "high" ? "above" : "below"} {formatPrice(hunt[0].sweptPrice, asset)}
              </div>
              <div className="text-micro text-muted">
                Reverted to {formatPrice(hunt[0].revertPrice, asset)} · {hunt[0].excursionBps.toFixed(1)} bps
              </div>
            </div>
          </div>
        )}
        {spoof.slice(0, 8).map((e) => (
          <div key={e.id} className="flex items-center justify-between px-4 py-2 font-mono text-2xs tabular">
            <span className="text-muted">{EXCHANGE_LABEL[e.exchangeId]}</span>
            <span className={e.side === "bid" ? "text-bid" : "text-ask"}>
              {e.side} {formatPrice(e.price, asset)}
            </span>
            <span className="text-warn">-{e.dropPct.toFixed(0)}%</span>
          </div>
        ))}
        {spoof.length === 0 && !hunt[0] && !absorption && (
          <div className="px-4 py-6 text-sm text-muted">No spoofed walls or stop hunts in the window.</div>
        )}
      </div>
    </section>
  );
}
