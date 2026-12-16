// Every Nimble class and subclass at level 20, with every pool option and every summon it can
// call, in an encounter on its own turn: each board tile that says it's ready is used (its first
// pick when it has picks) on a fresh copy of the sheet, and must answer with a result line or a
// change to the sheet. A tile that offers itself and then does nothing is a dead button.
// PARITY_OUT=<file> writes each class's tiles and what they did (the PR's checklist).
import { appendFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { NIMBLE_CLASSES } from '../data/nimble/classes'
import type { BattleTile } from '../composables/useBattleActions'
import type { NimbleSheet } from '../types/sheets'
import {
  actionsLeft,
  beginEncounter,
  counterCost,
  endTurn,
  gainWounds,
  rollInitiative,
  spendActions,
  spellshape,
  startTurn,
  turnActions,
  usableOffTurn,
} from '../utils/nimblePlay'
import { addCondition } from '../utils/nimbleConditions'
import { addSummon } from '../utils/nimbleSummons'
import { character, withSheet } from './helpers/board'
import { build, levelTo } from './helpers/nimble'

const g = globalThis as unknown as Record<string, (...a: unknown[]) => never>

function ready(cls: (typeof NIMBLE_CLASSES)[number], sub: string): NimbleSheet {
  const sheet = build(cls)
  levelTo(sheet, 20, sub)
  const have = new Set(sheet.abilities.map((a) => a.name))
  for (const pool of cls.pools)
    for (const o of pool.options)
      if (!have.has(o.name)) sheet.abilities.push({ name: o.name, src: pool.name, desc: o.desc })
  beginEncounter(sheet)
  sheet.inEncounter = true
  startTurn(sheet, 20)
  sheet.turnActive = true
  sheet.mana.current = sheet.mana.max
  sheet.resource.count = Math.max(sheet.resource.count, 3)
  sheet.resource.rolls = sheet.resource.kind === 'judgment' ? [4, 4] : sheet.resource.rolls
  return sheet
}

/** Each ready tile used on a fresh copy: [tile, what it said or changed]. */
function exercise(base: NimbleSheet, readied = 0): [string, string][] {
  /** Readies Mana Dice first (the Artificer's inventions and powered weapons need them). */
  const prep = () => {
    if (readied) (g.useNimbleActions!() as ReturnType<typeof useNimbleActions>).setReady(readied)
  }
  const out: [string, string][] = []
  withSheet(character(base, 'nimble', 20), () => {
    const summons = g.useNimbleSummons!() as ReturnType<typeof useNimbleSummons>
    for (const a of summons.available.value) addSummon(base, 20, a.id, { ignoreCap: true })
  })
  const runs = withSheet(character(structuredClone(base), 'nimble', 20), () => {
    prep()
    return (g.useBattleActions!() as ReturnType<typeof useBattleActions>).actions.value.flatMap(
      (t) =>
        t.unavailable !== ''
          ? []
          : t.choices
            ? t.choices.filter((c) => c.unavailable === '').map((c) => [t.key, c.key] as const)
            : [[t.key, ''] as const],
    )
  })
  for (const [key, choice] of runs) {
    const sheet = structuredClone(base)
    const said: string[] = []
    withSheet(character(sheet, 'nimble', 20), () => {
      prep()
      const board = g.useBattleActions!({ onResult: (m: string) => said.push(m) }) as ReturnType<
        typeof useBattleActions
      >
      const t: BattleTile | undefined = board.actions.value.find((x) => x.key === key)
      if (!t) return
      const pick = t.choices?.find((c) => c.key === choice)
      const before = JSON.stringify(sheet)
      try {
        if (pick) pick.use()
        else t.use()
      } catch (e) {
        out.push([t.name, `THREW ${(e as Error).message}`])
        return
      }
      const changed = JSON.stringify(sheet) !== before
      const line = said.join(' ').trim() || board.lastResult.value
      out.push([
        t.name + (pick ? ` (${pick.label})` : ''),
        line || (changed ? '(sheet changed)' : ''),
      ])
    })
  }
  return out
}

describe('every ready Nimble board tile does something', () => {
  for (const cls of NIMBLE_CLASSES)
    for (const sub of cls.subclasses)
      it(`${cls.name} · ${sub.name}`, () => {
        const sheet = ready(cls, sub.slug)
        const done = [
          ...exercise(sheet),
          ...(sheet.resource.kind === 'power' ? exercise(sheet, 2) : []),
        ]
        if (process.env.PARITY_OUT)
          appendFileSync(
            process.env.PARITY_OUT,
            done.map(([n, r]) => `${cls.name}\t${sub.name}\t${n}\t${r}`).join('\n') + '\n',
          )
        const dead = done
          .filter(([, r]) => !r || r.startsWith('THREW'))
          .map(([n, r]) => `${n} ${r}`)
        expect(dead).toEqual([])
        expect(done.length).toBeGreaterThan(3)
      })
})

/** What the rules say when they refuse: a tile that said it was ready shouldn't get these. */
const REFUSED =
  /already used a maneuver|takes \d+ actions?; you have|: not your turn|needs at least|is inoperable|needs \d+ mana|No actions left: they come back|works when you Defend, which needs/i

/** Uses every ready tile in turn on one sheet, as a player clicking down the list would. */
function inTurn(base: NimbleSheet): string[] {
  const refused: string[] = []
  withSheet(character(base, 'nimble', 20), () => {
    const said: string[] = []
    const board = g.useBattleActions!({ onResult: (m: string) => said.push(m) }) as ReturnType<
      typeof useBattleActions
    >
    const keys = board.actions.value.map((t) => t.key)
    for (const key of keys) {
      const t = board.actions.value.find((x) => x.key === key)
      if (!t || t.unavailable !== '') continue
      const pick = t.choices?.find((c) => c.unavailable === '')
      if (t.choices && !pick) continue
      said.length = 0
      if (pick) pick.use()
      else t.use()
      const line = said.join(' ')
      if (REFUSED.test(line)) refused.push(`${t.name}: ${line}`)
    }
  })
  return refused
}

describe('a tile that says it is ready is never refused', () => {
  for (const cls of NIMBLE_CLASSES)
    for (const sub of cls.subclasses)
      it(`${cls.name} · ${sub.name}`, () => {
        expect(inTurn(ready(cls, sub.slug))).toEqual([])
      })
})

/** Ready tiles that would spend an action while it isn't the hero's turn (Core p. 15). */
function offTurnSpenders(base: NimbleSheet): string[] {
  endTurn(base, 20)
  return withSheet(character(base, 'nimble', 20), () =>
    (g.useBattleActions!() as ReturnType<typeof useBattleActions>).actions.value
      .filter(
        (t) =>
          t.unavailable === '' &&
          t.kind !== 'reaction' &&
          t.actions > 0 &&
          !t.choices?.filter((c) => c.unavailable === '').every((c) => c.key === 'reaction') &&
          !usableOffTurn(counterCost(t.desc) ?? { actions: t.actions }, t.desc),
      )
      .map((t) => t.name),
  )
}

describe('off your turn, only reactions and free uses are ready', () => {
  for (const cls of NIMBLE_CLASSES)
    for (const sub of cls.subclasses)
      it(`${cls.name} · ${sub.name}`, () => {
        expect(offTurnSpenders(ready(cls, sub.slug))).toEqual([])
      })
})

/** A level `level` hero of `slug` (subclass `sub`), with these pool options added. */
function hero(slug: string, level: number, extra: string[] = [], sub = 0): NimbleSheet {
  const cls = NIMBLE_CLASSES.find((c) => c.slug === slug)!
  const sheet = build(cls)
  levelTo(sheet, level, cls.subclasses[sub]!.slug)
  for (const name of extra) {
    const o = cls.pools.flatMap((p) => p.options).find((x) => x.name === name)!
    sheet.abilities.push({ name: o.name, src: 'test', desc: o.desc })
  }
  return sheet
}

/** The board's tiles for `sheet` in `play`, with what they said. */
function board(
  sheet: NimbleSheet,
  level: number,
  play: (tile: (name: string) => BattleTile | undefined, said: string[]) => void,
) {
  const said: string[] = []
  withSheet(character(sheet, 'nimble', level), () => {
    const b = g.useBattleActions!({ onResult: (m: string) => said.push(m) }) as ReturnType<
      typeof useBattleActions
    >
    play((name) => b.actions.value.find((x) => x.name === name), said)
  })
}

function onTurn(sheet: NimbleSheet, level: number) {
  beginEncounter(sheet)
  sheet.inEncounter = true
  sheet.awaitingInitiative = false
  startTurn(sheet, level)
}

describe('played at the table', () => {
  it('Berserker: Rage waits for your turn, off-turn it is not ready', () => {
    const sheet = hero('berserker', 7)
    onTurn(sheet, 7)
    endTurn(sheet, 7)
    const spent = sheet.actionsSpent
    board(sheet, 7, (tile) => {
      expect(tile('Rage')!.unavailable).toBe('Not your turn')
      ;(g.useNimbleActions!() as ReturnType<typeof useNimbleActions>).rage()
    })
    expect(sheet.resource.active).toBe(false)
    expect(sheet.actionsSpent).toBe(spent)
  })

  it('Berserker: "Rage (2)" changes Rage, it is not a button that adds Fury Dice', () => {
    const sheet = hero('berserker', 7)
    onTurn(sheet, 7)
    board(sheet, 7, (tile) => expect(tile('Rage (2)')).toBeUndefined())
  })

  it('Berserker: Deathless Rage only while Dying, Unbreakable only while Raging', () => {
    const sheet = hero('berserker', 7, ['Deathless Rage'])
    onTurn(sheet, 7)
    board(sheet, 7, (tile) => {
      expect(tile('Deathless Rage')!.unavailable).toBe('Only while Dying')
      expect(tile('Unbreakable')!.unavailable).toBe('Only while Raging')
    })
    sheet.dying = true
    sheet.resource.active = true
    board(sheet, 7, (tile) => {
      expect(tile('Deathless Rage')!.unavailable).toBe('')
      expect(tile('Unbreakable')!.unavailable).toBe('')
    })
  })

  it('Commander: I Can Do This ALL DAY! waits until you drop to 0 HP, not spending Hit Dice at full', () => {
    const sheet = hero('commander', 7)
    onTurn(sheet, 7)
    board(sheet, 7, (tile) =>
      expect(tile('I Can Do This ALL DAY!')!.unavailable).toBe('Only at 0 HP'),
    )
    sheet.hp = 0
    sheet.dying = true
    board(sheet, 7, (tile) => {
      tile('I Can Do This ALL DAY!')!.use()
    })
    expect(sheet.hp).toBeGreaterThan(0)
  })

  it('Shadowmancer: a utility spell costs an action, a 1-minute cast waits until after combat', () => {
    const sheet = hero('shadowmancer', 7)
    sheet.spells.utility = ['Gravecraft', 'Ice Disk']
    onTurn(sheet, 7)
    sheet.actionsSpent = turnActions(sheet) - 1
    board(sheet, 7, (tile) => {
      expect(tile('Gravecraft')!.actions).toBe(1)
      expect(tile('Ice Disk')!.unavailable).toBe('Takes 1 min: not in combat')
      tile('Gravecraft')!.use()
      expect(tile('Gravecraft')!.unavailable).toBe('No actions left')
    })
  })

  it('Zephyr: Kinetic Momentum gains its Burst on a Wound by itself, with no button to gain more', () => {
    const sheet = hero('zephyr', 7)
    beginEncounter(sheet)
    sheet.inEncounter = true
    const said = rollInitiative(sheet, 7)
    expect(said).not.toContain('d0')
    expect(said).toContain('Bursts of Speed: ')
    startTurn(sheet, 7)
    board(sheet, 7, (tile) => expect(tile('Kinetic Momentum')).toBeUndefined())
    const before = sheet.resource.count
    gainWounds(sheet, 1, 7)
    expect(sheet.resource.count).toBe(before + 1)
  })

  it('Shadowmancer: Incapacitated can cast, use or react with nothing', () => {
    const sheet = hero('shadowmancer', 7)
    onTurn(sheet, 7)
    addCondition(sheet, 'Incapacitated')
    board(sheet, 7, (tile) => {
      for (const name of ['Summon Shadows', 'Defend', 'Help', 'Dread Visage'])
        expect(tile(name)!.unavailable, name).toBe('Incapacitated')
    })
  })

  it('The Cheat: actions stolen off-turn come out of the very next turn', () => {
    const sheet = hero('cheat', 7, ['“Creative” Accounting'])
    onTurn(sheet, 7)
    endTurn(sheet, 7)
    board(sheet, 7, (tile) => tile('“Creative” Accounting')!.use())
    expect(actionsLeft(sheet)).toBe(5)
    spendActions(sheet, 1)
    startTurn(sheet, 7)
    expect(actionsLeft(sheet)).toBe(1)
    board(sheet, 7, (tile) =>
      expect(tile('“Creative” Accounting')!.unavailable).toBe('Not 2 turns in a row'),
    )
  })

  it('The Cheat: actions spent past the stolen ones still count against the next turn', () => {
    const sheet = hero('cheat', 7, ['“Creative” Accounting'])
    onTurn(sheet, 7)
    endTurn(sheet, 7)
    board(sheet, 7, (tile) => tile('“Creative” Accounting')!.use())
    spendActions(sheet, 3)
    expect(actionsLeft(sheet)).toBe(2)
    startTurn(sheet, 7)
    expect(actionsLeft(sheet)).toBe(0)
  })

  it('Berserker: Unstoppable Brutality only takes its Wound while Raging', () => {
    const sheet = hero('berserker', 9, [], 1)
    onTurn(sheet, 9)
    board(sheet, 9, (tile) => {
      expect(tile('Unstoppable Brutality')!.unavailable).toBe('Only while Raging')
      tile('Unstoppable Brutality')!.use()
    })
    expect(sheet.wounds).toBe(0)
    sheet.resource.active = true
    board(sheet, 9, (tile) => expect(tile('Unstoppable Brutality')!.unavailable).toBe(''))
  })

  it('The Cheat: stealing actions shows as a gain, not as actions it costs', () => {
    const sheet = hero('cheat', 7, ['“Creative” Accounting'])
    onTurn(sheet, 7)
    board(sheet, 7, (tile) => expect(tile('“Creative” Accounting')!.actions).toBe(0))
  })

  it('Mage: Elemental Destruction spends up to your WIL in mana, not all of it', () => {
    const sheet = hero('mage', 9, ['Elemental Destruction'])
    onTurn(sheet, 9)
    const wil = sheet.stats.WIL
    expect(sheet.mana.current).toBeGreaterThan(wil)
    board(sheet, 9, (tile) => {
      const picks = tile('Elemental Destruction')!.choices!.map((c) => c.label)
      expect(picks.at(-1)).toBe(`${wil} mana`)
      expect(tile('Dimensional Compression')!.choices!.at(-1)!.label).toBe(
        `${sheet.mana.current} mana`,
      )
    })
    const mana = sheet.mana.current
    expect(spellshape(sheet, 9, 'Elemental Destruction', wil + 1)).toMatch(/at most/)
    expect(sheet.mana.current).toBe(mana)
  })

  it('Oathsworn: Condemn deals its 30 damage, it is not a roll', () => {
    const sheet = hero('oathsworn', 15)
    onTurn(sheet, 15)
    const said: string[] = []
    board(sheet, 15, (tile, out) => {
      tile('Condemn')!.use()
      said.push(...out)
    })
    expect(said.join(' ')).toContain('30 radiant damage, no roll')
    expect(said.join(' ')).not.toContain('Roll 30')
  })

  it('Stormshifter: a missed Zap strikes you for the damage it rolled', () => {
    const sheet = hero('stormshifter', 9)
    onTurn(sheet, 9)
    const hp = sheet.hp
    const random = vi.spyOn(Math, 'random').mockReturnValue(0)
    try {
      board(sheet, 9, (tile) => tile('Zap')!.use())
    } finally {
      random.mockRestore()
    }
    expect(sheet.hp).toBe(hp - 8)
  })

  it('Songweaver: Opportunistic Snark casts Vicious Mockery off your turn, for double damage', () => {
    const cls = NIMBLE_CLASSES.find((c) => c.slug === 'songweaver')!
    const sheet = hero(
      'songweaver',
      5,
      [],
      cls.subclasses.findIndex((s) => s.slug === 'snark'),
    )
    onTurn(sheet, 5)
    endTurn(sheet, 5)
    const left = actionsLeft(sheet)
    const said: string[] = []
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5)
    try {
      board(sheet, 5, (tile, out) => {
        expect(tile('Opportunistic Snark')).toBeUndefined()
        const mockery = tile('Vicious Mockery')!
        expect(mockery.unavailable).toBe('')
        const way = mockery.choices!.find((c) => c.key === 'reaction')!
        expect(way.label).toMatch(/double damage \(Opportunistic Snark\)/)
        expect(way.unavailable).toBe('')
        way.use()
        said.push(...out)
      })
    } finally {
      random.mockRestore()
    }
    expect(said.join(' ')).toContain(`${(3 + sheet.stats.INT + 2) * 2} psychic damage`)
    expect(sheet.reactionsUsed).toContain('Opportunistic Snark')
    expect(actionsLeft(sheet)).toBe(left - 1)
    board(sheet, 5, (tile) =>
      expect(tile('Vicious Mockery')!.choices!.find((c) => c.key === 'reaction')!.unavailable).toBe(
        'Used this round',
      ),
    )
  })

  it('Shepherd: Searing Light rolls its WIL d8', () => {
    const sheet = hero('shepherd', 9)
    onTurn(sheet, 9)
    const said: string[] = []
    board(sheet, 9, (tile, out) => {
      expect(tile('Searing Light')!.dice).toBe(`${sheet.stats.WIL}d8 heal or harm`)
      tile('Searing Light')!.use()
      said.push(...out)
    })
    expect(said.join(' ')).toMatch(
      new RegExp(`Searing Light: \\d+ HP of healing or radiant damage \\(${sheet.stats.WIL}d8: `),
    )
  })

  it('Oathsworn: Lay on Hands spends any amount of its pool for one action', () => {
    const sheet = hero('oathsworn', 5)
    onTurn(sheet, 5)
    const left = actionsLeft(sheet)
    board(sheet, 5, (tile) => {
      const pick = tile('Lay on Hands')!.choices!.find((c) => c.label === 'Spend 10')!
      expect(pick.unavailable).toBe('')
      pick.use()
    })
    expect(actionsLeft(sheet)).toBe(left - 1)
    board(sheet, 5, (tile) => expect(tile('Lay on Hands')!.detail).toMatch(/^15\/25 /))
    const songweaver = hero('songweaver', 15)
    onTurn(songweaver, 15)
    board(songweaver, 15, (tile) =>
      expect(tile('Songweaver’s Inspiration')!.choices).toBeUndefined(),
    )
  })

  it('Artificer: a repair check’s action back waits for the repair', () => {
    const sheet = hero('artificer', 15)
    if (!sheet.abilities.some((a) => a.name === 'Manabolt Cannon: Overload Dampener'))
      sheet.abilities.push({
        name: 'Manabolt Cannon: Overload Dampener',
        src: 'test',
        desc: '−3 repair DC. If you get a 20 or more, gain 1 action back.',
      })
    onTurn(sheet, 15)
    const left = actionsLeft(sheet)
    board(sheet, 15, (tile) => {
      const t = tile('Manabolt Cannon: Overload Dampener')!
      expect(t.unavailable).toBe('Only while repairing Manabolt Cannon')
    })
    expect(actionsLeft(sheet)).toBe(left)
    sheet.malfunctions = ['Manabolt Cannon']
    board(sheet, 15, (tile) => {
      const t = tile('Manabolt Cannon: Overload Dampener')!
      expect(t.unavailable).toBe('')
      expect(t.detail).toBe('Repaired on a 20+: gain 1 action')
      t.use()
    })
    expect(actionsLeft(sheet)).toBe(left + 1)
    expect(sheet.malfunctions).toEqual([])
    board(sheet, 15, (tile) => {
      const t = tile('Manabolt Cannon: Overload Dampener')!
      expect(t.unavailable).toBe('Only while repairing Manabolt Cannon')
      t.use()
    })
    expect(actionsLeft(sheet)).toBe(left + 1)
  })

  it('Shadowmancer: a Defend-for-free reaction spell keeps One with Shadows', () => {
    const sheet = hero('shadowmancer', 15, [], 0)
    onTurn(sheet, 15)
    board(sheet, 15, (tile) => tile('One with Shadows')!.use())
    expect(sheet.effects.some((e) => e.source === 'One with Shadows')).toBe(true)
    board(sheet, 15, (tile) => tile('Dread Visage')!.use())
    expect(sheet.effects.some((e) => e.source === 'One with Shadows')).toBe(true)
    board(sheet, 15, (tile) => tile('Flame Dart')!.use())
    expect(sheet.effects.some((e) => e.source === 'One with Shadows')).toBe(false)
  })
})
