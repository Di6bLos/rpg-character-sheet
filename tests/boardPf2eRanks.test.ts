// The PF2e board's spell tiles heighten from the tile: a spontaneous caster's spell offers the
// slot ranks the Spells panel's select offers (its own rank or higher, with slots left) as the
// tile's "− R3 +", and stepping it sets the same pick the panel casts from.
import { describe, expect, it } from 'vitest'
import type { Pf2eSpellAttack } from '../composables/usePf2eSpellAttacks'
import { tileSteps } from '../utils/battleActions'
import { defaultSheet } from '../utils/sheetDefaults'
import { character, withSheet } from './helpers/board'

const g = globalThis as unknown as Record<string, () => unknown>

function spell(picked: { at: number }, ranks = true): Pf2eSpellAttack {
  return {
    key: 'spell:fireball',
    id: 'fireball',
    name: 'Fireball',
    group: 'Rank 3',
    line: 'basic Reflex',
    summary: `basic Reflex · ${2 * picked.at}d6 fire`,
    text: 'A burst of flame.',
    why: '',
    cast: () => {},
    prompt: '',
    typed: () => {},
    ...(ranks
      ? {
          ranks: {
            options: [
              { rank: 3, left: 2, heightened: true },
              { rank: 5, left: 1, heightened: true },
            ],
            at: picked.at,
            set: (r: number) => (picked.at = r),
          },
        }
      : {}),
  }
}

function tilesFor(list: Pf2eSpellAttack[]) {
  const strikes = (g.providePf2eStrikes as () => unknown)()
  ;(g.providePf2eActions as unknown as (s: unknown) => unknown)(strikes)
  const registry = g.providePf2eSpellAttacks!() as { value: Record<string, Pf2eSpellAttack[]> }
  registry.value = { panel: list }
  const board = g.useBattlePf2eActions!() as {
    actions: { value: { name: string; detail: string; tierLabel?: string }[] }
  }
  return board.actions.value.filter((t) => t.name === 'Fireball')
}

describe('PF2e spell tiles heighten from the tile', () => {
  it("steps a spontaneous spell's slot rank and shows what it does there", () => {
    const picked = { at: 3 }
    withSheet(character(defaultSheet('pf2e'), 'pf2e', 9), () => {
      const [t] = tilesFor([spell(picked)])
      expect(t!.tierLabel).toBe('Rank 3')
      expect(t!.detail).toBe('basic Reflex · 6d6 fire')
      const [step] = tileSteps(t as never)
      expect(step).toMatchObject({ key: 'castWith', text: 'R3', min: 0, top: 1 })
      expect(step!.hint).toBe('Cast with: Rank 3 slot (2 left)')
      step!.set(1)
      expect(picked.at).toBe(5)
    })
  })

  it('offers no stepper where the rank is fixed (prepared slots, cantrips, focus spells)', () => {
    withSheet(character(defaultSheet('pf2e'), 'pf2e', 9), () => {
      const [t] = tilesFor([spell({ at: 3 }, false)])
      expect(tileSteps(t as never)).toEqual([])
    })
  })
})
