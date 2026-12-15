// Beastshift forms on the battle board (composables/useBattleActions statusTiles, useNimbleActions
// useEffect): Friend of Beasts waives a Harmless beast's charge, but Beastshift still costs its
// action, on the tile and when used.
import { describe, expect, it } from 'vitest'
import { NIMBLE_CLASSES } from '../data/nimble/classes'
import type { BattleTile } from '../composables/useBattleActions'
import {
  abilityCounters,
  actionsLeft,
  beginEncounter,
  rollInitiative,
  startTurn,
} from '../utils/nimblePlay'
import { character, withSheet } from './helpers/board'
import { build, levelTo } from './helpers/nimble'

const g = globalThis as unknown as {
  useBattleActions: (o: { onResult: (m: string) => void }) => {
    actions: { value: BattleTile[] }
  }
}

function fangClaw(sub = 'fang-claw') {
  const cls = NIMBLE_CLASSES.find((c) => c.slug === 'stormshifter')!
  const sheet = build(cls)
  levelTo(sheet, 7, sub)
  beginEncounter(sheet)
  rollInitiative(sheet, 7)
  startTurn(sheet, 7)
  return sheet
}

const tile = (sheet: ReturnType<typeof fangClaw>, name: string) =>
  withSheet(character(sheet, 'nimble', 7), () =>
    g.useBattleActions({ onResult: () => {} }).actions.value.find((t) => t.name === name),
  )

describe('Beastshift on the board', () => {
  it('Friend of Beasts waives the charge, not the action', () => {
    const sheet = fangClaw()
    expect(sheet.abilities.some((a) => a.name === 'Friend of Beasts')).toBe(true)
    const before = actionsLeft(sheet)
    const harmless = tile(sheet, 'Harmless beast')!
    expect(harmless.actions).toBe(1)
    expect(harmless.unavailable).toBe('')
    const usesBefore = JSON.stringify(sheet.uses)
    withSheet(character(sheet, 'nimble', 7), () =>
      g
        .useBattleActions({ onResult: () => {} })
        .actions.value.find((t) => t.name === 'Harmless beast')!
        .use(),
    )
    expect(sheet.effects.some((e) => e.source === 'Harmless beast')).toBe(true)
    expect(actionsLeft(sheet)).toBe(before - 1)
    expect(JSON.stringify(sheet.uses)).toBe(usesBefore)
  })

  it("the Sting attack's (1/round) is the form's, not a Direbeast Form counter that takes Interpose and mana", () => {
    const sheet = fangClaw('sky-storm')
    expect(sheet.abilities.some((a) => a.desc.includes('Gain the Sting attack ((1/round)'))).toBe(
      true,
    )
    expect(abilityCounters(sheet, 7).some((e) => e.ability.name.startsWith('Direbeast Form'))).toBe(
      false,
    )
    expect(tile(sheet, 'Direbeast Form (3)')).toBeUndefined()
    expect(tile(sheet, 'Beast of Nightmares')).toBeDefined()
  })
})
