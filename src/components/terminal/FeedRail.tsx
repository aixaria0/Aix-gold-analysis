import { EXCHANGES, EXCHANGE_LABEL } from "@/lib/engine/types";
import { useI18n } from "@/lib/i18n";
import { useTerminal } from "@/lib/store";
import { cn, formatPrice } from "@/lib/utils";

export function FeedRail() {
  const { t } = useI18n();
  const quotes = useTerminal((s) => s.quotes);
  const asset = useTerminal((s) => s.asset);
  const prices = useTerminal((s) => s.prices);
  const mid = prices[asset];
  const basis = useTerminal((s) => s.prediction?.basisBps ?? 0);

  return (
    <div className="min-w-0 border-t border-border bg-bg px-4 py-2 md:px-5">
      <div className="mb-2 hidden items-center justify-between text-micro text-subtle lg:flex">
        <span>{t("tape")}</span>
        <span className="font-mono tabular" dir="ltr">
          {t("basis")} {basis.toFixed(1)} bps
        </span>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {EXCHANGES.map((id) => {
          const q = quotes[id];
          const priced = q.price > 0 && Date.now() - q.receivedAt < 15_000;
          const on = priced;
          const delta = mid && q.price ? ((q.price - mid) / mid) * 10_000 : 0;
          return (
            <div
              key={id}
              className="flex w-36 shrink-0 items-center justify-between gap-3 rounded-md border border-border bg-surface px-3 py-2 lg:w-auto"
            >
              <div>
                <div className="flex items-center gap-1.5">
                  <span className={cn("size-1.5 rounded-full", on ? "bg-bid" : "bg-subtle")} />
                  <span className="text-2xs text-fg">{EXCHANGE_LABEL[id]}</span>
                </div>
                <div className="mt-0.5 font-mono text-micro tabular text-muted">
                  {q.price ? formatPrice(q.price, asset) : t("offline")}
                </div>
              </div>
              <div
                className={cn(
                  "text-right font-mono text-micro tabular",
                  q.price ? (delta >= 0 ? "text-bid" : "text-ask") : "text-subtle",
                )}
              >
                {q.price ? `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}` : "—"}
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-2xs text-subtle">
        {t("attribution")}{" "}
        <a className="underline" href="https://standardbullion.com" target="_blank" rel="noreferrer">
          standardbullion.com
        </a>
      </p>
    </div>
  );
}
