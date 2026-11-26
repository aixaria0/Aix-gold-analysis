import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AlertAction, Horizon, HorizonAlert } from "@/lib/engine/types";
import { HORIZON_LABEL } from "@/lib/engine/types";
import { formatPct, formatPrice } from "@/lib/utils";

export type Lang = "fa" | "en";

const STR = {
  app: { fa: "AIX", en: "AIX" },
  goldOz: { fa: "انس طلا", en: "Gold ounce" },
  troy: { fa: "اونس تروا", en: "troy oz" },
  buy: { fa: "خرید", en: "Buy" },
  sell: { fa: "فروش", en: "Sell" },
  wait: { fa: "صبر", en: "Wait" },
  entry: { fa: "ورود", en: "Entry" },
  stop: { fa: "استاپ لاس", en: "Stop loss" },
  target: { fa: "هدف", en: "Target" },
  now: { fa: "قیمت الان", en: "Now" },
  prob: { fa: "احتمال", en: "Probability" },
  rr: { fa: "ریسک به ریوارد", en: "R:R" },
  tools: { fa: "ابزارها و جزئیات", en: "Tools and detail" },
  hideTools: { fa: "بستن ابزارها", en: "Hide tools" },
  historyUnavailable: { fa: "سابقهٔ نمودار در دسترس نیست. دوباره بازه را انتخاب کنید.", en: "History is unavailable. Select the interval to retry." },
  waitingForQuotes: { fa: "در انتظار دریافت قیمت بازار", en: "Waiting for market quotes" },
  dataNote: { fa: "قیمت‌ها از چند منبع جمع‌آوری می‌شوند و ممکن است با تأخیر برسند. سناریوها برای تحلیل‌اند.", en: "Quotes are aggregated and may be delayed. Scenarios are for research." },
  loadingChart: { fa: "چارت طلا در حال بارگذاری است", en: "Loading the gold chart" },
  venues: { fa: "منبع", en: "venues" },
  sessionAsia: { fa: "سشن آسیا", en: "Asia" },
  sessionLondon: { fa: "سشن لندن", en: "London" },
  sessionNy: { fa: "سشن نیویورک", en: "New York" },
  sessionOverlap: { fa: "همپوشانی لندن و نیویورک", en: "London–NY overlap" },
  chart: { fa: "نمودار طلا · سابقهٔ PAXG", en: "Gold chart · PAXG history" },
  book: { fa: "دفتر سفارش", en: "Book" },
  prints: { fa: "معاملات", en: "Prints" },
  guards: { fa: "محافظ‌ها", en: "Guards" },
  live: { fa: "زنده", en: "Live" },
  guarded: { fa: "محافظ", en: "Guarded" },
  broker: { fa: "اسپرد بروکر", en: "Broker spread" },
  round: { fa: "سطح گرد", en: "Round level" },
  ifFlat: { fa: "اگر به استاپ بخورد، ببند", en: "Close if this prints" },
  allTf: { fa: "همه بازه‌ها", en: "Every timeframe" },
  tape: { fa: "منابع قیمت طلا", en: "Gold price sources" },
  attribution: { fa: "بخشی از قیمت دیلر: Standard Bullion", en: "Dealer print: Data by Standard Bullion" },
  vol: { fa: "حجم ۲۴س", en: "24h vol" },
  dayRange: { fa: "محدوده ۲۴س", en: "24h range" },
  mid: { fa: "میانه", en: "Mid" },
  spread: { fa: "اسپرد", en: "Spread" },
  micro: { fa: "میکروپرایس", en: "Microprice" },
  lean: { fa: "تمایل", en: "Lean" },
  cvd: { fa: "سی‌وی‌دی", en: "CVD" },
  mixed: { fa: "مختلط", en: "mixed" },
  offline: { fa: "قطع", en: "offline" },
  spoof: { fa: "دیوار جعلی و سویپ", en: "Spoof & sweep" },
  bookTitle: { fa: "دفتر سفارش انس", en: "XAU book" },
  tapeTitle: { fa: "پرینت‌های انس", en: "XAU prints" },
  most: { fa: "محتمل‌ترین قیمت", en: "Most possible price" },
  fromNow: { fa: "از قیمت الان", en: "from now" },
  sideOdds: { fa: "احتمال همین سمت", en: "Probability this side prints" },
  nearMass: { fa: "تمرکز نزدیک قیمت", en: "Mass near this price" },
  medianPath: { fa: "میانه مسیر", en: "Median path" },
  stance: { fa: "موضع", en: "Stance" },
  actual: { fa: "واقعی", en: "Actual" },
  onPath: { fa: "روی مسیر", en: "On path" },
  tracking: { fa: "انحراف", en: "Tracking" },
  upProb: { fa: "احتمال صعود", en: "Up probability" },
  confidence: { fa: "اطمینان", en: "Confidence" },
  band: { fa: "عرض باند", en: "Band width" },
  hitRate: { fa: "نرخ برد", en: "Hit rate" },
  warming: { fa: "در حال گرم شدن", en: "warming" },
  lastExpiry: { fa: "سررسید قبلی", en: "Last expiry" },
  hit: { fa: "درست", en: "hit" },
  miss: { fa: "غلط", en: "miss" },
  predicted: { fa: "پیش‌بینی", en: "Predicted" },
  printed: { fa: "ثبت شد", en: "printed" },
  left: { fa: "مانده", en: "left" },
  elapsed: { fa: "گذشته", en: "elapsed" },
  expired: { fa: "تمام شد", en: "expired" },
  drivers: { fa: "محرک‌های این بازه", en: "Drivers into this horizon" },
  watching: { fa: "در حال پایش", en: "Watching" },
  lang: { fa: "EN", en: "فا" },
  basis: { fa: "بیشترین اختلاف", en: "max basis" },
  fake: { fa: "جعلی", en: "fake" },
  sweep: { fa: "سویپ", en: "sweep" },
  ema: { fa: "میانگین", en: "EMA" },
} as const;

export type CopyKey = keyof typeof STR;

const HORIZON_FA: Record<Horizon, string> = {
  "1s": "۱ ثانیه",
  "5s": "۵ ثانیه",
  "15s": "۱۵ ثانیه",
  "1m": "۱ دقیقه",
  "5m": "۵ دقیقه",
  "15m": "۱۵ دقیقه",
  "1h": "۱ ساعت",
  "4h": "۴ ساعت",
  "1d": "۱ روز",
  "1w": "۱ هفته",
  "1mo": "۱ ماه",
};

const REGIME: Record<string, { fa: string; en: string }> = {
  Warming: { fa: "در حال آماده شدن", en: "Warming" },
  Shock: { fa: "شوک", en: "Shock" },
  Range: { fa: "رنج", en: "Range" },
  Uptrend: { fa: "روند صعودی", en: "Uptrend" },
  Downtrend: { fa: "روند نزولی", en: "Downtrend" },
  Drift: { fa: "دریفت", en: "Drift" },
};

const DRIVER: Record<string, { fa: string; en: string }> = {
  Microstructure: { fa: "دفتر سفارش", en: "Microstructure" },
  "Flow / whales": { fa: "نهنگ‌ها", en: "Flow / whales" },
  Trend: { fa: "روند", en: "Trend" },
  "Mean revert": { fa: "بازگشت", en: "Mean revert" },
};

type Ctx = {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggle: () => void;
  t: (key: CopyKey) => string;
  horizon: (h: Horizon) => string;
  regime: (label: string) => string;
  driver: (label: string) => string;
  action: (a: AlertAction) => string;
};

const I18nContext = createContext<Ctx | null>(null);
const LANGUAGE_STORAGE_KEY = "aix-gold-lang";

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("fa");

  useEffect(() => {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY) ?? localStorage.getItem("chimera-lang");
    if (saved === "en" || saved === "fa") setLangState(saved);
  }, []);

  const setLang = (next: Lang) => {
    setLangState(next);
    localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
    document.documentElement.lang = next;
  };

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<Ctx>(() => {
    const t = (key: CopyKey) => STR[key][lang];
    return {
      lang,
      setLang,
      toggle: () => setLang(lang === "fa" ? "en" : "fa"),
      t,
      horizon: (h) => (lang === "fa" ? HORIZON_FA[h] : HORIZON_LABEL[h]),
      regime: (label) => REGIME[label]?.[lang] ?? label,
      driver: (label) => DRIVER[label]?.[lang] ?? label,
      action: (a) => STR[a][lang],
    };
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n outside provider");
  return ctx;
}

export function goldSession(now = new Date()): "asia" | "london" | "ny" | "overlap" {
  const h = now.getUTCHours();
  const london = h >= 7 && h < 16;
  const ny = h >= 13 && h < 21;
  if (london && ny) return "overlap";
  if (london) return "london";
  if (ny) return "ny";
  return "asia";
}

export function explain(lang: Lang, alert: HorizonAlert, horizonLabel: string): string {
  const px = formatPrice(alert.target, "XAU");
  const stop = formatPrice(alert.stop, "XAU");
  const move = formatPct(alert.movePct);
  const prob = alert.probability.toFixed(0);
  if (lang === "en") {
    if (alert.action === "wait") {
      return `Wait through ${horizonLabel}. Most possible print ${px} (${move}) sits inside the noise. Stop if you still enter: ${stop}.`;
    }
    const verb = alert.action === "buy" ? "Buy" : "Sell";
    return `${verb} into ${horizonLabel}. Target ${px} (${move}) · ${prob}% · stop ${stop}.`;
  }
  if (alert.action === "wait") {
    return `صبر تا پایان ${horizonLabel}. محتمل‌ترین قیمت ${px} (${move}) داخل نویز است. استاپ اگر وارد شوی: ${stop}.`;
  }
  const verb = alert.action === "buy" ? "خرید" : "فروش";
  return `${verb} تا پایان ${horizonLabel}. هدف ${px} (${move}) · احتمال ${prob}٪ · استاپ ${stop}.`;
}
