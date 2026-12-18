// Regression tests for the fifth class pass: each bug the seeded fuzz (fuzz.test.ts) or the fresh
// read of the rules found, with the seed that found it.
import { describe, expect, it } from 'vitest'
import { shallowRef } from 'vue'
import { provideActionUndo } from '../../composables/useActionUndo'
import type { BattleTile } from '../../composables/useBattleActions'
import type { NimbleSheet } from '../../types/sheets'
import { applyConditionChange } from '../../utils/heroConditionChange'
import { keepPlayState, restoreLevel } from '../../utils/levelHistory'
import { applyNimbleLevel, syncCompanions } from '../../utils/nimbleBuild'
import { applyEffect } from '../../utils/nimbleEffects'
import { beginEncounter, endTurn } from '../../utils/nimblePlay'
import { character, withSheet } from '../helpers/board'
import { fuzz, runFor } from './fuzz'
import { hero, onTurn, play } from './kit'

const g = globalThis as unknown as Record<string, (...a: unknown[]) => never>

/** The board with the battle board's Undo, in one scope, as HeroScope mounts them. */
function board<T>(
  sheet: NimbleSheet,
  level: number,
  fn: (b: {
    tile: (name: string) => BattleTile | undefined
    undo: ReturnType<typeof provideActionUndo>
    sheet: () => NimbleSheet
  }) => T,
): T {
  return withSheet(character(sheet, 'nimble', level), () => {
    const editor = g.useSheet!() as unknown as { draft: { value: { sheet: NimbleSheet } } }
    const undo = provideActionUndo(shallowRef(editor) as never, () => {})
    const b = g.useBattleActions!({}) as unknown as { actions: { value: BattleTile[] } }
    return fn({
      tile: (name) => b.actions.value.find((t) => t.name === name),
      undo,
      sheet: () => editor.draft.value.sheet,
    })
  })
}

/** Replays a Reconfigure from `target` with the recorded picks, as ReconfigureDialog does. */
function reconfigure(sheet: NimbleSheet, level: number, target: number): NimbleSheet {
  const before = JSON.parse(JSON.stringify(sheet)) as NimbleSheet
  const copy = JSON.parse(JSON.stringify(sheet)) as NimbleSheet
  const recorded = Object.fromEntries((sheet.levelHistory ?? []).map((e) => [e.level, e.nimble!]))
  restoreLevel(copy, target)
  syncCompanions(copy)
  for (let l = target + 1; l <= level; l++) applyNimbleLevel(copy, l, recorded[l]!)
  keepPlayState(copy, before)
  return copy
}

describe('Shared: Reconfigure and going back a level keep play state', () => {
  it('mana spent stays spent through a Reconfigure, even from a level with no mana (seed 1130)', () => {
    const sheet = hero('mage', 3, 'control')
    sheet.mana.current = sheet.mana.max - 1
    expect(reconfigure(sheet, 3, 1).mana).toEqual(sheet.mana)
    expect(reconfigure(sheet, 3, 2).mana).toEqual(sheet.mana)
  })

  it('going back a level keeps the mana spent, so going back up never refills it (seed 1247)', () => {
    const sheet = hero('shepherd', 5, 'malice')
    sheet.mana.current = 2
    const spent = sheet.mana.max - 2
    const input = sheet.levelHistory!.find((e) => e.level === 5)!.nimble!
    restoreLevel(sheet, 4)
    expect(sheet.mana.max - sheet.mana.current).toBe(spent)
    applyNimbleLevel(sheet, 5, input)
    expect(sheet.mana.current).toBe(2)
  })

  it('a level’s snapshot never brings back an old End turn or the Reprieve choice (seed 1130)', () => {
    const sheet = onTurn(hero('oathsworn', 11, 'refuge'), 11)
    const input = sheet.levelHistory!.find((e) => e.level === 11)!.nimble!
    endTurn(sheet, 11)
    sheet.courageFirst = true
    restoreLevel(sheet, 10)
    applyNimbleLevel(sheet, 11, input)
    beginEncounter(sheet, 11)
    expect(sheet.levelHistory!.every((e) => !('lastTurn' in e.before))).toBe(true)
    restoreLevel(sheet, 10)
    expect(sheet.lastTurn).toBeUndefined()
    expect(sheet.courageFirst).toBe(true)
  })

  it('a companion that comes back is the same one: its id (its initiative seat), HP and place (seeds 1351, 1650)', () => {
    const sheet = hero('shadowmancer', 13, 'abyssal-depths', ['My Favored Pet'])
    syncCompanions(sheet)
    sheet.summons.push({ id: 'g1', def: 'greater-shadow', name: 'Greater Shadow', hp: 1, hpMax: 1 })
    const pet = sheet.summons.find((m) => m.def === 'favored-pet')!
    const after = reconfigure(sheet, 13, 2)
    expect(after.summons).toEqual(sheet.summons)
    expect(after.summons.find((m) => m.def === 'favored-pet')!.id).toBe(pet.id)
  })
})

describe('Shared: Undo puts back what paid for an attack', () => {
  it('No Escape, then the attack it paid for, then Undo: the attack is still paid (seed 1325)', () => {
    const sheet = hero('hunter', 9, 'wild-heart')
    beginEncounter(sheet, 9)
    board(sheet, 9, ({ tile, undo }) => {
      expect(tile('Dagger')!.unavailable).toBe('Not your turn')
      tile('No Escape')!.use()
      expect(tile('Dagger')!.unavailable).toBe('')
      tile('Dagger')!.use()
      expect(tile('Dagger')!.unavailable).toBe('Not your turn')
      undo.undo()
      expect(tile('Dagger')!.unavailable).toBe('')
    })
  })

  it('an undone own-dice attack takes its It crit button with it (seed 1988)', () => {
    const sheet = onTurn(hero('zephyr', 13, 'flame'), 13)
    sheet.ownDice = true
    board(sheet, 13, ({ tile, undo }) => {
      const crits = () => tile('Unarmed Strike: It crit')
      const before = crits()?.unavailable
      tile('Unarmed Strike')!.use()
      undo.undo()
      expect(crits()?.unavailable).toBe(before)
    })
  })
})

describe('Shared: Undo of a spell still being cast', () => {
  it('puts the cast back without it taking effect (seed 3873)', () => {
    const sheet = onTurn(hero('stormshifter', 15, 'sky-storm'), 15)
    sheet.spells.learned = [...new Set([...sheet.spells.learned, 'Arc Lightning'])]
    sheet.spells.schools = [...new Set([...sheet.spells.schools, 'lightning'])]
    sheet.mana.current = sheet.mana.max
    sheet.actionsSpent = 2
    const before = JSON.stringify(sheet)
    board(sheet, 15, ({ tile, undo, sheet: now }) => {
      tile('Arc Lightning')!.use()
      expect(now().casting.spell).toBe('Arc Lightning')
      undo.undo()
      expect(JSON.stringify(now())).toBe(before)
    })
  })
})

describe('Stormshifter: Beastshift', () => {
  it('Opportunity Attack is not Ready when no attack can be picked (Harmless beast, seed 1910)', () => {
    const sheet = onTurn(hero('stormshifter', 4, 'fang-claw'), 4)
    applyEffect(sheet, 4, 'Harmless beast')
    endTurn(sheet, 4)
    play(sheet, 4, ({ tile }) => {
      const oa = tile('Opportunity Attack')!
      expect(oa.choices!.every((c) => c.unavailable)).toBe(true)
      expect(oa.unavailable).not.toBe('')
    })
  })

  it.each(['Fearsome Beast', 'Harmless beast'])(
    '%s can’t be taken at 0 HP: it lasts until you drop to 0 HP (seed 3392)',
    (form) => {
      const sheet = onTurn(hero('stormshifter', 8, 'fang-claw'), 8)
      sheet.hp = 0
      sheet.dying = true
      play(sheet, 8, ({ tile }) => expect(tile(form)!.unavailable).toBe('Not at 0 HP'))
      expect(sheet.tempHp).toBe(0)
    },
  )
})

describe('Stormshifter: Windborne Protector at 0 HP', () => {
  it('doesn’t shift into a Fearsome Beast (the form ends at 0 HP), so no temp HP (seed 4094)', () => {
    const sheet = onTurn(hero('stormshifter', 8, 'fang-claw'), 8)
    endTurn(sheet, 8)
    sheet.mana.current = sheet.mana.max
    sheet.hp = 0
    sheet.dying = true
    play(sheet, 8, ({ tile, said }) => {
      tile('Windborne Protector')!.use()
      expect(said.join(' ')).toMatch(/At 0 HP you don't stay in Fearsome Beast form/)
    })
    expect(sheet.effects).toEqual([])
    expect(sheet.tempHp).toBe(0)
  })
})

describe('Zephyr: Airshift (fresh read, Heroes p. 70)', () => {
  it('the GM can’t make a conscious Zephyr Grappled; at 0 HP they can', () => {
    const sheet = hero('zephyr', 6, 'flame', ['Airshift'])
    expect(applyConditionChange(sheet, { condition: 'Grappled', add: true } as never)).toMatch(
      /Airshift/,
    )
    expect(sheet.conditions).not.toContain('Grappled')
    sheet.hp = 0
    applyConditionChange(sheet, { condition: 'Grappled', add: true } as never)
    expect(sheet.conditions).toContain('Grappled')
  })

  it('other heroes are Grappled as before', () => {
    const sheet = hero('berserker', 6)
    applyConditionChange(sheet, { condition: 'Grappled', add: true } as never)
    expect(sheet.conditions).toContain('Grappled')
  })
})

describe('Fuzz seeds that found the bugs above replay clean', () => {
  it.each([
    [1130, 'mage', 'control', 60],
    [1247, 'shepherd', 'malice', 60],
    [1325, 'hunter', 'wild-heart', 120],
    [1351, 'hunter', 'beastmaster', 80],
    [1650, 'shadowmancer', 'abyssal-depths', 80],
    [1910, 'stormshifter', 'fang-claw', 30],
    [1988, 'zephyr', 'flame', 30],
    [3392, 'stormshifter', 'fang-claw', 80],
    [3873, 'stormshifter', 'sky-storm', 30],
    [4094, 'stormshifter', 'fang-claw', 30],
  ] as const)('seed %i (%s %s)', (seed, slug, sub, steps) => {
    expect(fuzz(runFor(seed, slug, sub), steps)).toEqual([])
  })
})
