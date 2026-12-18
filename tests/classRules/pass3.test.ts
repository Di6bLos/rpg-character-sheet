import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { character, withSheet } from '../helpers/board'
import { recordLevel, restoreLevel } from '../../utils/levelHistory'
import { applyNimbleLevel } from '../../utils/nimbleBuild'
import { pickLevel } from '../../utils/nimbleAutoBuild'
import { holdAllyEffect } from '../../utils/nimbleAllyEffects'
import { addCondition } from '../../utils/nimbleConditions'
import { applyCastEffect, applyEffect } from '../../utils/nimbleEffects'
import {
  actionsLeft,
  beginEncounter,
  endEncounter,
  endTurn,
  gainAction,
  newRound,
  rage,
  safeRest,
  startTurn,
  turnActions,
} from '../../utils/nimblePlay'
import { receiveNimbleAlly } from '../../utils/allyEffects'
import { moveAction } from '../../utils/nimbleTracked'
import { faces, hero, onTurn, play } from './kit'

describe('Shared: the Move tile', () => {
  it('needs an action left on your turn', () => {
    const sheet = onTurn(hero('zephyr', 3), 3)
    sheet.actionsSpent = 4
    play(sheet, 3, ({ tile }) => expect(tile('Move')!.unavailable).toBe('No actions left'))
    expect(moveAction(sheet)).toBe('Move: No actions left.')
  })

  it.each(['Grappled', 'Restrained'])('can’t be used while %s (speed 0)', (condition) => {
    const sheet = onTurn(hero('berserker', 3), 3)
    addCondition(sheet, condition)
    play(sheet, 3, ({ tile }) => expect(tile('Move')!.unavailable).toMatch(/can’t move/))
    expect(sheet.actionsSpent).toBe(0)
  })
})

describe('Shared: a cast in progress when the encounter ends', () => {
  it('takes effect at once (no turns are left to pay it), so spells can be cast again', () => {
    const sheet = onTurn(hero('mage', 10, 'control'), 10)
    sheet.spells.schools = ['fire', 'ice', 'lightning']
    sheet.spells.learned = ['Pyroclasm', 'Flame Dart']
    sheet.mana.current = sheet.mana.max
    sheet.actionsSpent = 2
    play(sheet, 10, ({ spells }) => {
      const s = spells.tiers.value.flatMap((g) => g.spells).find((x) => x.name === 'Pyroclasm')!
      spells.cast(s)
    })
    expect(sheet.casting.spell).toBe('Pyroclasm')
    expect(endEncounter(sheet, 10)).toContain('Pyroclasm takes effect')
    expect(sheet.casting.actions).toBe(0)
    play(sheet, 10, ({ tile }) => expect(tile('Flame Dart')!.unavailable).toBe(''))
  })
})

describe('Shared: what ends when the encounter does', () => {
  it.each([
    ['Alacrity', 'Charged'],
    ['Flame Barrier', 'Flame Barrier'],
  ])('%s (%s) ends with combat, not at the next encounter', (spell, condition) => {
    const sheet = onTurn(hero('mage', 10), 10)
    applyCastEffect(sheet, 10, spell)
    expect(sheet.conditions).toContain(condition)
    endEncounter(sheet, 10)
    expect(sheet.effects.map((e) => e.source)).not.toContain(spell)
    expect(sheet.conditions).not.toContain(condition)
  })

  it('a new seat while still in the last fight ends that fight first (Shield Wall, Rage, encounter mana)', () => {
    const sheet = onTurn(hero('berserker', 6), 6)
    rage(sheet, 6)
    sheet.mana.temp = 3
    holdAllyEffect(sheet, { key: 'shield-wall', from: 'Thorne', value: 2 })
    expect(beginEncounter(sheet, 6)).toContain('The last encounter ended')
    expect(sheet.allyEffects).toEqual([])
    expect(sheet.mana.temp).toBe(0)
    expect(sheet.resource.active).toBe(false)
    expect(sheet.awaitingInitiative).toBe(true)
  })
})

describe('Shared: going back a level keeps play state', () => {
  it('ally effects spent or received after the level-up stay as they are', () => {
    const sheet = hero('oathsworn', 5)
    holdAllyEffect(sheet, { key: 'courage', from: 'Thorne' })
    recordLevel(sheet, 6)
    applyNimbleLevel(sheet, 6, { hpGain: 5, statBumps: {}, picks: pickLevel(sheet, 6) })
    sheet.allyEffects = [{ key: 'mandate', from: 'Thorne', value: 8 }]
    restoreLevel(sheet, 5)
    expect(sheet.allyEffects).toEqual([{ key: 'mandate', from: 'Thorne', value: 8 }])
  })
})

describe('Shared: Dazed after reactions', () => {
  it('takes an action that is there: a turn already spent on reactions stays at 0, and a gift still lands', () => {
    const sheet = onTurn(hero('berserker', 3), 3)
    endTurn(sheet, 3)
    sheet.actionsSpent = 3
    addCondition(sheet, 'Dazed')
    startTurn(sheet, 3)
    expect(actionsLeft(sheet)).toBe(0)
    gainAction(sheet)
    expect(actionsLeft(sheet)).toBe(1)
  })
})

describe('Shadowmancer: Glacial Resilience', () => {
  it('ends the negative conditions only: helpful statuses and the forms behind them stay', () => {
    const sheet = onTurn(hero('shadowmancer', 11, 'abyssal-depths'), 11)
    for (const c of ['Prone', 'Dazed', 'Poisoned', 'Grappled', 'Helped', 'Electrocharge'])
      addCondition(sheet, c)
    applyEffect(sheet, 11, 'Glacial Resilience')
    expect(sheet.conditions).toEqual(
      expect.arrayContaining(['Helped', 'Electrocharge', 'Charged', 'Glacial Resilience']),
    )
    for (const c of ['Prone', 'Dazed', 'Poisoned', 'Grappled'])
      expect(sheet.conditions).not.toContain(c)
    expect(Object.keys(sheet.conditionEnds)).not.toContain('Dazed')
  })
})

describe('Shadowmancer: Pilfered Power over the limit', () => {
  it('a reaction spell is paid before the patron’s damage drops you, so it never waits a turn', () => {
    const sheet = onTurn(hero('shadowmancer', 10, 'red-dragon'), 10)
    endTurn(sheet, 10)
    sheet.actionsSpent = 2
    sheet.resource.count = 99
    sheet.hp = 1
    const random = vi.spyOn(Math, 'random').mockImplementation(faces(20, 1))
    try {
      play(sheet, 10, ({ tile }) => tile('Flame Barrier')!.use())
    } finally {
      random.mockRestore()
    }
    expect(sheet.dying).toBe(true)
    expect(sheet.casting.actions).toBe(0)
    expect(sheet.effects.map((e) => e.source)).toContain('Flame Barrier')
  })
})

describe('Hunter: Thrill of the Hunt moves with their own limit', () => {
  it.each(['Grease Trap', 'Snare Trap'])(
    '%s: one tile, in Reactions, a charge and its 1/encounter both spent',
    (name) => {
      const sheet = onTurn(hero('hunter', 10, 'shadowpath', [name]), 10)
      sheet.resource.count = 2
      play(sheet, 10, ({ tile, board }) => {
        expect(board.filter((x) => x.name === name)).toHaveLength(1)
        const t = tile(name)!
        expect(t.group).toBe('react')
        t.use()
      })
      play(sheet, 10, ({ tile }) => {
        expect(tile(name)!.unavailable).toBe('Used this encounter')
      })
      expect(sheet.resource.count).toBe(1)
      expect(sheet.actionsSpent).toBe(1)
    },
  )

  it('Wild Instinct (1/round, free with no charges): once a round even with no charges', () => {
    const sheet = onTurn(hero('hunter', 10, 'shadowpath', ['Wild Instinct']), 10)
    sheet.resource.count = 0
    play(sheet, 10, ({ tile }) => tile('Wild Instinct')!.use())
    play(sheet, 10, ({ tile }) =>
      expect(tile('Wild Instinct')!.unavailable).toBe('Used this round'),
    )
  })
})

describe('Hunter: a companion’s attack is one tile', () => {
  it('Go for the Throat! is offered once (the companion’s attack), with its limits', () => {
    const sheet = onTurn(hero('hunter', 11, 'beastmaster'), 11)
    sheet.resource.count = 5
    play(sheet, 11, ({ board, tile }) => {
      expect(board.filter((t) => /Go for the Throat!/.test(t.name))).toHaveLength(1)
      tile('Small companion: Go for the Throat!')!.use()
    })
    play(sheet, 11, ({ tile }) =>
      expect(tile('Small companion: Go for the Throat!')!.unavailable).toMatch(/per round/),
    )
  })
})

describe('Cheat and Artificer: a limited use grants its gain only when spent', () => {
  it.each([
    ['cheat', 'scoundrel', 20, 'Heads I Win, Tails You Lose'],
    ['artificer', 'inventor', 16, 'Aethertuned Jerkin: Chronoshard Modulator'],
  ] as const)(
    '%s: %s has no free Trigger tile beside its 1/encounter use',
    (slug, sub, level, name) => {
      const sheet = onTurn(hero(slug, level, sub, slug === 'cheat' ? [name] : []), level)
      play(sheet, level, ({ board, tile }) => {
        expect(board.filter((t) => t.name === name)).toHaveLength(1)
        tile(name)!.use()
      })
      const after = { temp: sheet.tempHp, left: actionsLeft(sheet) }
      play(sheet, level, ({ board }) =>
        board.filter((t) => t.name === name).forEach((t) => t.unavailable || t.use()),
      )
      expect({ temp: sheet.tempHp, left: actionsLeft(sheet) }).toEqual(after)
    },
  )
})

describe('Ally play: what a hero is given lasts until the right boundary', () => {
  const held = (sheet: ReturnType<typeof hero>) => [
    ...(sheet.allyEffects ?? []).filter((e) => e.key !== 'status').map((e) => e.key),
    ...sheet.conditions.filter((c) => ['Helped', 'Warded', 'Electrocharge', 'Flying'].includes(c)),
  ]
  it.each([
    ['Inspiration', 'inspiration', ['turnEnd', 'turnStart', 'round'], 'encounter'],
    ['Optimistic', 'reroll', ['turnEnd', 'turnStart', 'round'], 'encounter'],
    ['Shining Mandate', 'mandate', ['turnEnd', 'turnStart', 'round'], 'encounter'],
    ['Courage', 'courage', ['turnEnd', 'turnStart', 'round'], 'encounter'],
    ['Shield Wall', 'shield-wall', ['turnEnd', 'turnStart', 'round'], 'encounter'],
    ['Move it', 'move-it', ['turnEnd', 'turnStart'], 'round'],
    ['Action next turn', 'next-action', ['turnEnd'], 'turnStart'],
    ['Helped', 'Helped', ['turnEnd', 'turnStart'], 'turnEnd'],
    ['Warded', 'Warded', ['turnEnd', 'turnStart', 'round'], 'encounter'],
    ['Electrocharge', 'Electrocharge', ['turnEnd', 'turnStart', 'round'], 'encounter'],
  ] as const)('%s: kept through %j, gone at %s', (name, key, kept, gone) => {
    const sheet = onTurn(hero('berserker', 6), 6)
    if (name === 'Helped') {
      addCondition(sheet, 'Helped')
      holdAllyEffect(sheet, { key: 'status', from: 'Lark', status: 'Helped' })
    } else receiveNimbleAlly(sheet, { system: 'nimble', name, value: 2 }, 'Thorne')
    expect(held(sheet)).toContain(key)
    const step = (s: string) =>
      s === 'turnEnd'
        ? endTurn(sheet, 6)
        : s === 'turnStart'
          ? startTurn(sheet, 6)
          : s === 'round'
            ? newRound(sheet, 6)
            : endEncounter(sheet, 6)
    for (const s of kept) {
      step(s)
      expect(held(sheet), `after ${s}`).toContain(key)
    }
    step(gone)
    expect(held(sheet), `after ${gone}`).not.toContain(key)
  })

  it('outside combat, Inspiration and Mandate wait for a Safe Rest', () => {
    const sheet = hero('berserker', 6)
    receiveNimbleAlly(sheet, { system: 'nimble', name: 'Inspiration' }, 'Lark')
    receiveNimbleAlly(sheet, { system: 'nimble', name: 'Shining Mandate', value: 8 }, 'Thorne')
    beginEncounter(sheet, 6)
    expect(sheet.allyEffects).toHaveLength(2)
    endEncounter(sheet, 6)
    receiveNimbleAlly(sheet, { system: 'nimble', name: 'Inspiration' }, 'Lark')
    safeRest(sheet, 6)
    expect(sheet.allyEffects).toEqual([])
  })
})

describe('Shared: conditions that wait for a turn end with combat', () => {
  it.each(['Dazed', 'Helped', 'Slowed', 'Taunted', 'True Strike'])(
    '%s doesn’t carry into the next encounter’s first turn',
    (condition) => {
      const sheet = onTurn(hero('berserker', 3), 3)
      addCondition(sheet, condition)
      endEncounter(sheet, 3)
      expect(sheet.conditions).not.toContain(condition)
      beginEncounter(sheet, 3)
      startTurn(sheet, 3)
      expect(actionsLeft(sheet)).toBe(turnActions(sheet) - sheet.actionsSpent)
      expect(sheet.actionsSpent).toBe(0)
    },
  )
})

describe('Oathsworn: an attack spell cast over two turns', () => {
  it('Condemn started with 1 action left deals its damage when it takes effect, not before', async () => {
    const sheet = onTurn(hero('oathsworn', 14, 'refuge'), 14)
    sheet.mana.current = sheet.mana.max
    sheet.actionsSpent = 2
    const g = globalThis as unknown as Record<string, (o?: object) => never>
    const said: string[] = []
    await withSheet(character(sheet, 'nimble', 14), async () => {
      const board = g.useBattleActions!({ onResult: (m: string) => said.push(m) }) as {
        actions: { value: { name: string; use: () => void }[] }
      }
      board.actions.value.find((t) => t.name === 'Condemn')!.use()
      expect(said.at(-1)).toContain('Its damage comes when it takes effect')
      expect(said.at(-1)).not.toMatch(/\d+ radiant damage/)
      const live = (g.useSheet!() as { draft: { value: { sheet: typeof sheet } } }).draft.value
      endTurn(live.sheet, 14)
      startTurn(live.sheet, 14)
      await nextTick()
      expect(said.at(-1)).toMatch(/^Condemn takes effect: \d+ radiant damage/)
    })
  })
})
