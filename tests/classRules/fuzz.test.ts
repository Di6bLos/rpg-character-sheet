// Seeded random play for every subclass (tests/classRules/fuzz.ts): legal board moves, turn
// steps, rests, the GM's damage and conditions, allies' effects, level changes, Reconfigure and
// Undo, with the sheet's invariants checked after every move. A failure names its seed and step;
// `fuzz(runFor(seed, slug, sub), steps, true)` replays it with the moves that led there.
//
// The default run is a fast subset. The heavy run: NIMBLE_FUZZ=<seeds per subclass>
// (NIMBLE_FUZZ_STEPS=<moves per run>, default 300) npx vitest run tests/classRules/fuzz.test.ts
import { describe, expect, it } from 'vitest'
import { fuzz, runFor, SUBCLASSES } from './fuzz'

const HEAVY = Number(process.env.NIMBLE_FUZZ ?? 0)
const SEEDS = HEAVY || 2
const STEPS = HEAVY ? Number(process.env.NIMBLE_FUZZ_STEPS ?? 300) : 80

const RUNS = SUBCLASSES.flatMap(([slug, sub], i) =>
  Array.from({ length: SEEDS }, (_, k) => [slug, sub, 1000 + (i * SEEDS + k) * 13] as const),
)

describe(`Fuzz: ${RUNS.length} seeded runs of ${STEPS} moves keep every invariant`, () => {
  it.each(RUNS)(
    '%s (%s) seed %i',
    (slug, sub, seed) => {
      expect(fuzz(runFor(seed, slug, sub), STEPS)).toEqual([])
    },
    600_000,
  )
})
