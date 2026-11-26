import { clamp, mulberry32 } from "./math";

export type Species = "momentum" | "meanrev" | "breakout" | "range";

export const SPECIES: readonly Species[] = ["momentum", "meanrev", "breakout", "range"];

export const SPECIES_LABEL: Record<Species, string> = {
  momentum: "Momentum",
  meanrev: "Mean revert",
  breakout: "Vol breakout",
  range: "Range grid",
};

export interface Genome {
  id: string;
  species: Species;
  lookback: number;
  entryZ: number;
  levels: number;
  spacing: number;
  mult: number;
  tp: number;
  stop: number;
}

export interface Fitness {
  trainRet: number;
  trainDd: number;
  oosRet: number;
  oosDd: number;
  oosTrades: number;
  oosWins: number;
  oosWinRate: number;
  buyHold: number;
  fitness: number;
  gated: boolean;
  equity: number[];
}

export interface Organism {
  genome: Genome;
  fitness: Fitness | null;
  alive: boolean;
  gen: number;
}

export function geneVector(g: Genome): number[] {
  return [
    g.lookback / 48,
    g.entryZ / 2.5,
    g.levels / 8,
    g.spacing / 3,
    (g.mult - 1) / 1,
    g.tp / 4,
    g.stop / 12,
  ];
}

let seq = 1;

export function randomGenome(rng: () => number, species: Species): Genome {
  const pick = (a: number, b: number, step = 0.01) => {
    const t = a + rng() * (b - a);
    return Math.round(t / step) * step;
  };
  return {
    id: `g${seq++}`,
    species,
    lookback: Math.round(pick(8, 48, 1)),
    entryZ: pick(0.25, 2.4, 0.05),
    levels: Math.round(pick(2, 8, 1)),
    spacing: pick(0.3, 3, 0.05),
    mult: pick(1, 2, 0.05),
    tp: pick(0.35, 3.8, 0.05),
    stop: pick(1.2, 11, 0.1),
  };
}

export function crossover(rng: () => number, a: Genome, b: Genome): Genome {
  const take = <K extends keyof Genome>(k: K): Genome[K] => (rng() < 0.5 ? a[k] : b[k]);
  return {
    id: `g${seq++}`,
    species: take("species"),
    lookback: take("lookback"),
    entryZ: take("entryZ"),
    levels: take("levels"),
    spacing: take("spacing"),
    mult: take("mult"),
    tp: take("tp"),
    stop: take("stop"),
  };
}

export function mutate(rng: () => number, g: Genome, p = 0.18): Genome {
  const jitter = (v: number, lo: number, hi: number, s: number) =>
    clamp(v + (rng() - 0.5) * 2 * s, lo, hi);
  const next = { ...g, id: `g${seq++}` };
  if (rng() < p) next.lookback = Math.round(jitter(next.lookback, 8, 48, 6));
  if (rng() < p) next.entryZ = Math.round(jitter(next.entryZ, 0.25, 2.4, 0.35) * 20) / 20;
  if (rng() < p) next.levels = Math.round(jitter(next.levels, 2, 8, 1));
  if (rng() < p) next.spacing = Math.round(jitter(next.spacing, 0.3, 3, 0.4) * 20) / 20;
  if (rng() < p) next.mult = Math.round(jitter(next.mult, 1, 2, 0.2) * 20) / 20;
  if (rng() < p) next.tp = Math.round(jitter(next.tp, 0.35, 3.8, 0.4) * 20) / 20;
  if (rng() < p) next.stop = Math.round(jitter(next.stop, 1.2, 11, 1.2) * 10) / 10;
  if (rng() < 0.06) next.species = SPECIES[Math.floor(rng() * SPECIES.length)]!;
  return next;
}

export function seededRng(seed: number) {
  return mulberry32(seed >>> 0);
}
