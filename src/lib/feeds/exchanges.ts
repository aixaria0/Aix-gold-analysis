import type { Asset, ExchangeId } from "@/lib/engine/types";
import { XAU_SYMBOL } from "./symbols";

export const WS_URL: Record<ExchangeId, string> = {
  mt5: "",
  bullion: "",
  goldapi: "",
  coinbase: "wss://ws-feed.exchange.coinbase.com",
  kraken: "wss://ws.kraken.com",
  okx: "wss://ws.okx.com:8443/ws/v5/public",
  bitfinex: "wss://api-pub.bitfinex.com/ws/2",
  bitstamp: "wss://ws.bitstamp.net",
  gemini: "wss://api.gemini.com/v1/marketdata/",
  gate: "wss://api.gateio.ws/ws/v4/",
};

export function geminiUrl(_asset: Asset): string {
  return `${WS_URL.gemini}${XAU_SYMBOL.geminiWs}`;
}

export function coinbaseProduct(_asset: Asset): string {
  return XAU_SYMBOL.coinbase;
}