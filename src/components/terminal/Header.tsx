import { EXCHANGES } from "@/lib/engine/types";
import { goldSession, useI18n } from "@/lib/i18n";
import { useTerminal } from "@/lib/store";
import { cn, formatPct, formatPrice, formatUsd } from "@/lib/utils";

export function Header() {
  const { t, toggle, regime } = useI18n();
  const asset = useTerminal((s) => s.asset);
  const price = useTerminal((s) => s.prices[asset]);
  const ch = useTerminal((s) => s.change24h[asset]);
  const volume = useTerminal((s) => s.volume24h[asset]);
  const live = useTerminal((s) => s.liveFeeds);
  const regimeLabel = useTerminal((s) => s.prediction?.regimeLabel);
  const up = ch >= 0;
  const session = goldSession();
  const sessionLabel =
    session === "overlap" ? t("sessionOverlap") : session === "london" ? t("sessionLondon") : session === "ny" ? t("sessionNy") : t("sessionAsia");

  return (
    <header className="flex min-w-0 flex-wrap items-center gap-3 border-b border-border bg-bg px-3 py-2.5 md:px-5">
      <div className="flex items-center gap-2.5">
        <Mark />
        <div className="leading-tight">
          <div className="text-sm font-semibold tracking-tight">{t("app")}</div>
          <div className="text-2xs text-subtle">{t("goldOz")}</div>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 items-baseline gap-3">
        <div className="font-mono text-2xl font-medium tabular tracking-tight md:text-3xl" dir="ltr">
          {price ? formatPrice(price, asset) : "—"}
        </div>
        <div className={cn("font-mono text-sm tabular", up ? "text-bid" : "text-ask")} dir="ltr">
          {formatPct(ch)}
        </div>
        <div className="hidden text-2xs text-subtle sm:block">
          {t("vol")} <span className="font-mono tabular" dir="ltr">{formatUsd(volume || 0)}</span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {regimeLabel ? (
          <span className="hidden rounded-sm bg-surface px-2 py-1 text-2xs text-muted md:inline">{regime(regimeLabel)}</span>
        ) : null}
        <span className="hidden rounded-sm bg-surface px-2 py-1 text-2xs text-muted lg:inline">{sessionLabel}</span>
        <span className="font-mono text-2xs tabular text-muted" dir="ltr">
          {live}/{EXCHANGES.length}
        </span>
        <button
          type="button"
          onClick={toggle}
          className="h-11 min-w-11 rounded-md border border-border bg-surface px-3 text-sm text-fg sm:h-9"
        >
          {t("lang")}
        </button>
      </div>
    </header>
  );
}

function Mark() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <rect width="28" height="28" rx="8" className="fill-elevated" />
      <path d="M8 18.5 L14 7.5 L20 18.5" className="stroke-warn" fill="none" strokeWidth="1.6" />
      <path d="M10.2 14.6 H17.8" className="stroke-fg" fill="none" strokeWidth="1.6" />
    </svg>
  );
}
