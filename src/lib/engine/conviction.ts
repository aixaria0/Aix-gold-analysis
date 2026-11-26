import { clamp, stdDev } from "./math";

export type ConvictionDecision = "enter" | "arm" | "hold" | "reduce" | "exit";

export interface SignalScores {
  imbalance: number;
  micropriceBias: number;
  rsi: number;
  macd: number;
  bollingerB: number;
  emaTrend: number;
  momentum: number;
  volumeTrend: number;
}

export interface ConvictionResult {
  score: number;
  decision: ConvictionDecision;
  blocked: boolean;
  conflictLevel: number;
  signals: SignalScores;
}

export const SIGNAL_WEIGHTS = {
  imbalance: 0.2,
  micropriceBias: 0.1,
  rsi: 0.15,
  macd: 0.15,
  bollingerB: 0.1,
  emaTrend: 0.1,
  momentum: 0.1,
  volumeTrend: 0.1,
} as const;

const ENTER_THRESHOLD = 72;
const ARM_THRESHOLD = 60;
const EXIT_THRESHOLD = 28;
const REDUCE_THRESHOLD = 40;
const CONFLICT_BLOCK_LEVEL = 0.5;
const CONFLICT_MAX_DAMPING = 0.6;

function signedToScore(signed: number): number {
  return clamp(50 + 50 * signed, 0, 100);
}

function normalizeWithScale(value: number, scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return 50;
  return signedToScore(clamp(value / scale, -1, 1));
}

function deriveDecision(score: number): ConvictionDecision {
  if (score >= ENTER_THRESHOLD) return "enter";
  if (score >= ARM_THRESHOLD) return "arm";
  if (score <= EXIT_THRESHOLD) return "exit";
  if (score <= REDUCE_THRESHOLD) return "reduce";
  return "hold";
}

export interface ConvictionInput {
  imbalanceScore: number;
  micropriceBias: number;
  rsi: number;
  macdHistogram: number;
  macdNormalizer: number;
  price: number;
  bollingerUpper: number;
  bollingerLower: number;
  ema: number;
  emaNormalizer: number;
  momentumRate: number;
  momentumNormalizer: number;
  buyRatio: number;
  volumeCurrent: number;
  volumeAverage: number;
}

export function computeConvictionScore(input: ConvictionInput): ConvictionResult {
  const bandwidth = input.bollingerUpper - input.bollingerLower;
  const bollingerB =
    Number.isFinite(bandwidth) && bandwidth > 0
      ? clamp(((input.price - input.bollingerLower) / bandwidth) * 100, 0, 100)
      : 50;
  const emaTrend =
    input.ema > 0
      ? normalizeWithScale((input.price - input.ema) / input.ema, input.emaNormalizer)
      : 50;
  const blend = input.volumeAverage > 0 ? clamp(input.volumeCurrent / (2 * input.volumeAverage), 0, 1) : 1;
  const directional = clamp(input.buyRatio, 0, 1) * 100;
  const volumeTrend = clamp(50 + (directional - 50) * blend, 0, 100);

  const signals: SignalScores = {
    imbalance: clamp(input.imbalanceScore, 0, 100),
    micropriceBias: clamp(input.micropriceBias, 0, 100),
    rsi: clamp(input.rsi, 0, 100),
    macd: normalizeWithScale(input.macdHistogram, input.macdNormalizer),
    bollingerB,
    emaTrend,
    momentum: normalizeWithScale(input.momentumRate, input.momentumNormalizer),
    volumeTrend,
  };

  const rawScore =
    signals.imbalance * SIGNAL_WEIGHTS.imbalance +
    signals.micropriceBias * SIGNAL_WEIGHTS.micropriceBias +
    signals.rsi * SIGNAL_WEIGHTS.rsi +
    signals.macd * SIGNAL_WEIGHTS.macd +
    signals.bollingerB * SIGNAL_WEIGHTS.bollingerB +
    signals.emaTrend * SIGNAL_WEIGHTS.emaTrend +
    signals.momentum * SIGNAL_WEIGHTS.momentum +
    signals.volumeTrend * SIGNAL_WEIGHTS.volumeTrend;

  const deviation = stdDev(Object.values(signals));
  const conflictLevel = clamp(deviation / 50, 0, 1);
  const damping = conflictLevel * CONFLICT_MAX_DAMPING;
  const score = clamp(rawScore * (1 - damping) + 50 * damping, 0, 100);
  return {
    score,
    decision: deriveDecision(score),
    blocked: conflictLevel > CONFLICT_BLOCK_LEVEL,
    conflictLevel,
    signals,
  };
}
