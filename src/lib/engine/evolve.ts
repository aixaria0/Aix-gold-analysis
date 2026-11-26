import type { Candle } from "./types";
import {
  SPECIES,
  crossover,
  mutate,
  randomGenome,
  type Genome,
  type Organism,
  type Species,
  seededRng,
} from "./genome";
import { scoreGenome } from "./gridbot";

export const POP = 40;
const IMMIGRANTS = 8;

export interface Generation {
  n: number;
  organisms: Organism[];
  killed: number;
  leader: Organism | null;
  speciesBest: Record<Species, number>;
  at: number;
}

function scoreAll(pop: Organism[], candles: readonly Candle[]): Organism[] {
  return pop.map((o) => {
    const fitness = scoreGenome(o.genome, candles);
    return { ...o, fitness, alive: fitness.gated || fitness.fitness > -0.04 };
  });
}

function tournament(rng: () => number, pool: Organism[]): Organism {
  const a = pool[Math.floor(rng() * pool.length)]!;
  const b = pool[Math.floor(rng() * pool.length)]!;
  const fa = a.fitness?.fitness ?? -1;
  const fb = b.fitness?.fitness ?? -1;
  return fa >= fb ? a : b;
}

export function seedPopulation(seed: number, gen = 1): Organism[] {
  const rng = seededRng(seed + gen * 9973);
  const out: Organism[] = [];
  const per = POP / SPECIES.length;
  for (const species of SPECIES) {
    for (let i = 0; i < per; i++) {
      out.push({ genome: randomGenome(rng, species), fitness: null, alive: true, gen });
    }
  }
  return out;
}

export function evolveOnce(
  prev: Organism[],
  candles: readonly Candle[],
  gen: number,
  seed: number,
): Generation {
  const rng = seededRng(seed + gen * 7919);
  const scored = scoreAll(prev, candles);
  const ranked = [...scored].sort((a, b) => (b.fitness?.fitness ?? -9) - (a.fitness?.fitness ?? -9));
  const gated = ranked.filter((o) => o.fitness?.gated);
  const killed = scored.filter((o) => !o.alive).length;

  const keep: Organism[] = [];
  const seen = new Set<string>();
  const take = (o: Organism | undefined) => {
    if (!o || seen.has(o.genome.id)) return;
    seen.add(o.genome.id);
    keep.push({ ...o, gen });
  };
  for (const o of ranked.slice(0, 4)) take(o);
  for (const s of SPECIES) {
    take(ranked.find((o) => o.genome.species === s));
  }

  const next: Organism[] = [...keep];
  for (let i = 0; i < IMMIGRANTS && next.length < POP; i++) {
    const species = SPECIES[Math.floor(rng() * SPECIES.length)]!;
    next.push({ genome: randomGenome(rng, species), fitness: null, alive: true, gen });
  }
  while (next.length < POP) {
    const pool = ranked.filter((o) => o.alive).length >= 8 ? ranked.filter((o) => o.alive) : ranked;
    const p1 = tournament(rng, pool);
    const same = pool.filter((o) => o.genome.species === p1.genome.species);
    const p2 = tournament(rng, same.length ? same : pool);
    const child = mutate(rng, crossover(rng, p1.genome, p2.genome));
    next.push({ genome: child, fitness: null, alive: true, gen });
  }

  const filled = scoreAll(next.slice(0, POP), candles);
  const leader =
    gated[0] ??
    [...filled].sort((a, b) => (b.fitness?.oosRet ?? -9) - (a.fitness?.oosRet ?? -9))[0] ??
    null;

  const speciesBest = {} as Record<Species, number>;
  for (const s of SPECIES) {
    const best = filled.filter((o) => o.genome.species === s);
    speciesBest[s] = best.reduce((m, o) => Math.max(m, o.fitness?.fitness ?? -1), -1);
  }

  return { n: gen, organisms: filled, killed, leader, speciesBest, at: Date.now() };
}

export function kellyFraction(g: Genome, oosWinRate: number, oosRet: number) {
  const wr = Math.min(0.72, Math.max(0.35, oosWinRate || 0.5));
  const rr = Math.max(0.4, Math.min(3, g.tp / Math.max(0.4, g.stop)));
  const edge = wr - (1 - wr) / rr;
  const k = Math.max(0, Math.min(0.25, edge * 0.5));
  return oosRet < 0 ? k * 0.4 : k;
}

export function inspectLabel(g: Genome) {
  return `${g.species} · lb ${g.lookback} · z ${g.entryZ.toFixed(2)} · ${g.levels}lv`;
}
