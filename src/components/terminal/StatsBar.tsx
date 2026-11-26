import { HORIZONS } from "@/lib/engine/types";
import { useI18n } from "@/lib/i18n";
import { useTerminal } from "@/lib/store";
import { cn, formatPrice, formatUsd } from "@/lib/utils";

export function StatsBar() {
  const { t } = useI18n();
  const asset = useTerminal((s) => s.asset);
  const book = useTerminal((s) => s.aggregated);
  const prediction = useTerminal((s) => s.prediction);
  const high = useTerminal((s) => s.high24h[asset]);
  const low = useTerminal((s) => s.low24h[asset]);
  const price = useTerminal((s) => s.prices[asset]);
  const range = high > low && price ? Math.min(100, Math.max(0, ((price - low) / (high - low)) * 100)) : 50;

  return (
    <div className="grid grid-cols-2 gap-px border-b border-border bg-border sm:grid-cols-3 lg:grid-cols-6">
      <Cell label={t("mid")} value={book.mid ? formatPrice(book.mid, asset) : "—"} />
      <Cell label={t("spread")} value={book.spreadBps !== null ? `${book.spreadBps.toFixed(1)} bps` : "—"} />
      <Cell
        label={t("micro")}
        value={prediction?.microprice ? formatPrice(prediction.microprice, asset) : "—"}
      />
      <Cell
        label={t("lean")}
        value={
          prediction?.consensus
            ? prediction.consensus.lean === "mixed"
              ? `${prediction.consensus.wait} ${t("wait")}`
              : `${t(prediction.consensus.lean)} ${prediction.consensus.lean === "buy" ? prediction.consensus.buy : prediction.consensus.sell}/${HORIZONS.length}`
            : "—"
        }
        tone={
          prediction?.consensus?.lean === "buy" ? "bid" : prediction?.consensus?.lean === "sell" ? "ask" : undefined
        }
      />
      <Cell
        label={t("cvd")}
        value={prediction ? `${prediction.cvd >= 0 ? "+" : ""}${formatUsd(prediction.cvd).replace("$", "")}` : "—"}
        tone={prediction && prediction.cvd >= 0 ? "bid" : prediction ? "ask" : undefined}
      />
      <div className="bg-bg px-4 py-2.5">
        <div className="text-micro text-subtle">{t("dayRange")}</div>
        {high > 0 && low > 0 ? (
          <>
            <div className="mt-1 font-mono text-2xs tabular text-muted">
              {formatPrice(low, asset)}
              <span className="mx-1 text-subtle">→</span>
              {formatPrice(high, asset)}
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-elevated">
              <div className="relative h-1 w-full">
                <div
                  className="absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-fg"
                  style={{ left: `${range}%` }}
                />
              </div>
            </div>
          </>
        ) : (
          <div className="mt-1 font-mono text-sm tabular text-fg">—</div>
        )}
      </div>
    </div>
  );
}

function Cell({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "bid" | "ask";
}) {
  return (
    <div className="bg-bg px-4 py-2.5">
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
