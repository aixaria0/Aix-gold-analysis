import { useEffect, useState } from "react";
import { useI18n, I18nProvider } from "@/lib/i18n";
import { useTerminal } from "@/lib/store";
import { cn } from "@/lib/utils";
import { FeedRail } from "./FeedRail";
import { Guards } from "./Guards";
import { Header } from "./Header";
import { HorizonStrip } from "./HorizonStrip";
import { MonteCarlo } from "./MonteCarlo";
import { OrderBook } from "./OrderBook";
import { PredictionPanel } from "./PredictionPanel";
import { PriceChart } from "./PriceChart";
import { StatsBar } from "./StatsBar";
import { Tape } from "./Tape";
import { TradeDeck } from "./TradeDeck";
import { WatchBar } from "./WatchBar";

type MobilePane = "book" | "tape" | "guard";

export function Terminal() {
  return (
    <I18nProvider>
      <Desk />
    </I18nProvider>
  );
}

function Desk() {
  const start = useTerminal((s) => s.start);
  const stop = useTerminal((s) => s.stop);
  const { lang, t } = useI18n();
  const [tools, setTools] = useState(false);
  const [pane, setPane] = useState<MobilePane>("book");

  useEffect(() => {
    start();
    return () => stop();
  }, [start, stop]);

  return (
    <div dir={lang === "fa" ? "rtl" : "ltr"} className="flex min-h-dvh min-w-0 flex-col overflow-x-hidden bg-bg text-fg">
      <Header />
      <TradeDeck />
      <PriceChart />
      <p className="border-b border-border px-3 py-2 text-2xs text-muted md:px-5">
        {t("dataNote")}
      </p>
      <div className="sticky bottom-0 z-20 border-t border-border bg-bg/95 px-3 py-2 backdrop-blur md:px-5">
        <button
          type="button"
          aria-expanded={tools}
          onClick={() => setTools((v) => !v)}
          className="h-12 w-full rounded-md bg-elevated text-sm font-medium text-fg"
        >
          {tools ? t("hideTools") : t("tools")}
        </button>
      </div>
      {tools && (
        <div className="min-w-0">
          <StatsBar />
          <HorizonStrip />
          <WatchBar />
          <PredictionPanel />
          <MonteCarlo />
          <div className="hidden min-h-64 min-w-0 grid-cols-3 border-t border-border lg:grid">
            <OrderBook />
            <Tape />
            <Guards />
          </div>
          <div className="min-w-0 lg:hidden">
            <div className="flex border-t border-border bg-surface p-1">
              {(
                [
                  ["book", t("book")],
                  ["tape", t("prints")],
                  ["guard", t("guards")],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPane(id)}
                  className={cn("h-11 flex-1 rounded-sm text-sm", pane === id ? "bg-elevated text-fg" : "text-muted")}
                >
                  {label}
                </button>
              ))}
            </div>
            {pane === "book" && <OrderBook />}
            {pane === "tape" && <Tape />}
            {pane === "guard" && <Guards />}
          </div>
          <FeedRail />
        </div>
      )}
    </div>
  );
}
