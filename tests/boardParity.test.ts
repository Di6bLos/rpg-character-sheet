// Board parity: everything a player could do from the Nimble sheet's panels (useNimbleActions,
// useNimbleSpells, useNimbleSummons, the inventions and the class resource) has a tile on the
// battle board (useBattleActions) with the same options: weapon toggles, Zealot mana, readied
// Mana Dice, upcast, other cast ways, a spell's target checkbox, a reaction's picks. Every class
// at levels 1, 2, 5 and 7 with each subclass, and at 7 with every pool option and utility spell
// it could pick, so no option goes untested.
import { appendFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { NIMBLE_CLASSES } from '../data/nimble/classes'
import { SPELLS } from '../data/nimble/spells'
import type { ClassDef } from '../data/nimble/types'
import type { NimbleSheet } from '../types/sheets'
import { abilityBaseName, knownUtilitySpells } from '../utils/nimbleBuild'
import { abilityTrigger, operateInvention, spellshapeCost } from '../utils/nimblePlay'
import { addSummon } from '../utils/nimbleSummons'
import { wearItem } from '../utils/nimbleItems'
import { syncWornArmor } from '../utils/nimbleWornArmor'
import { ABILITY_ROLLS } from '../data/nimble/effects'
import { abilityRollDice } from '../utils/nimbleEffects'
import { targetNeed } from '../utils/nimbleSpellRules'
import type { BattleTile } from '../composables/useBattleActions'
import { sectionsFor, tileSteps } from '../utils/battleActions'
import { character, withSheet } from './helpers/board'
import { build, levelTo } from './helpers/nimble'

type Need =
  | 'upcast'
  | 'choices'
  | 'extra'
  | 'zealot'
  | 'need'
  | 'manaDice'
  | 'react'
  | 'pool'
  | 'dice'
  | 'limit'
  | 'single'

interface Play {
  name: string
  from: string
  needs: Need[]
}

const g = globalThis as unknown as Record<string, () => Record<string, { value: unknown }>>

/** What the sheet's panels offered, read from the sheet's own composables. */
function sheetPlays(sheet: NimbleSheet): Play[] {
  const nimble = g.useNimbleActions!() as never as ReturnType<typeof useNimbleActions>
  const spells = g.useNimbleSpells!() as never as ReturnType<typeof useNimbleSpells>
  const summons = g.useNimbleSummons!() as never as ReturnType<typeof useNimbleSummons>
  const out: Play[] = []
  const add = (name: string, from: string, needs: (Need | false)[] = []) =>
    out.push({ name, from, needs: needs.filter((n): n is Need => !!n) })
  for (const w of nimble.attacks.value)
    add(w.name, 'weapon', [
      !!w.optionalDice && 'extra',
      w.zealot && 'zealot',
      w.zealot && 'pool',
      w.poweredBy && 'manaDice',
    ])
  for (const i of nimble.inventionAttacks.value) add(i.name, 'invention attack', ['manaDice'])
  for (const i of nimble.inventions.value.filter((x) => !x.attack))
    add(i.name, 'invention', [
      'manaDice',
      (i.use === 'plate' || i.use === 'jerkin') && 'react',
      i.use === 'tether' && 'choices',
    ])
  type Castable = ReturnType<typeof useNimbleSpells>['tiers']['value'][number]['spells'][number]
  const castNeeds = (s: Castable): (Need | false)[] => [
    s.canUpcast && 'upcast',
    (s.alts.length > 0 || !!s.bloodLabel) && 'choices',
    !!targetNeed(s) && 'need',
    s.tier > 0 && 'pool',
  ]
  for (const a of spells.spellAttacks.value) add(a.name, 'spell attack', castNeeds(a.spell))
  for (const s of spells.tiers.value.flatMap((t) => t.spells)) add(s.name, 'spell', castNeeds(s))
  for (const s of spells.reactionSpells.value)
    add(s.name, 'reaction spell', [...castNeeds(s), 'react'])
  for (const s of knownUtilitySpells(sheet)) add(s.name, 'utility spell')
  for (const r of nimble.reactions.value)
    add(r.name, 'reaction', [
      'react',
      r.name === 'Opportunity Attack' && nimble.opportunityOptions.value.length > 0 && 'choices',
    ])
  for (const a of nimble.abilityActions.value)
    add(a.name, 'ability action', [/\bmana\b/.test(a.costText) && 'pool'])
  for (const a of nimble.attackAbilities.value) add(a.name, 'attack ability')
  for (const a of nimble.abilities.value.filter((x) => !x.linked && !x.companion))
    for (const c of a.counters) add(c.name || a.name, 'limited use')
  for (const o of nimble.linkedOptions.value) add(o.name, 'resource option', ['pool'])
  for (const o of nimble.companionOptions.value) add(o.name, 'companion option', ['pool'])
  const attackMoves = new Set(nimble.attackAbilities.value.map((a) => a.name))
  for (const m of nimble.resource.value?.moves ?? [])
    add(
      m.name,
      attackMoves.has(m.name) ? 'resource move (attack)' : 'resource move',
      attackMoves.has(m.name) ? ['pool', 'single', m.src === 'Maneuver' && 'limit'] : ['pool'],
    )
  for (const a of sheet.abilities) {
    if (abilityTrigger(sheet, 7, a.desc)) add(a.name, 'trigger')
    if (spellshapeCost(a.desc)) add(a.name, 'spellshaper')
  }
  for (const e of nimble.effects.value) add(e.source, 'effect')
  for (const m of nimble.malfunctions.value)
    if (m.on || sheet.ownDice) add(`${m.name}: ${m.label}`, 'malfunction')
  for (const a of summons.summonAttacks.value) add(a.name, 'summon attack')
  for (const r of ABILITY_ROLLS)
    if (
      sheet.abilities.some((a) => abilityBaseName(a.name) === r.ability) &&
      abilityRollDice(sheet, r.ability)
    )
      add(r.ability, 'gadget roll', ['dice'])
  if (summons.spirit.value) add(`${summons.spirit.value.name} heals`, 'spirit heal', ['pool'])
  const r = nimble.resource.value
  // Readying Mana Dice is no action of its own: each powered weapon and invention above carries
  // the stepper ('manaDice'), so the resource itself has no tile.
  if (r?.kind === 'rage') add(r.name, 'resource')
  if (r?.kind === 'judgment') add(`Roll ${r.diceName} Dice`, 'resource')
  return out
}

/** The tile has the "− N +" on its face for `key` (Mana Dice, upcast tier, an amount). */
function step(t: BattleTile, key: string): boolean {
  return tileSteps(t).some((x) => x.key === key)
}

function hasNeed(t: BattleTile, need: Need): boolean {
  switch (need) {
    case 'upcast':
      return step(t, 'upcast')
    case 'choices':
      return !!t.choices?.length
    case 'extra':
      return !!t.grips?.some((x) => x.key === 'extra')
    case 'zealot':
      return !!t.amount?.label?.startsWith('Zealot') && step(t, 'amount')
    case 'need':
      return !!t.grips?.some((x) => x.key.startsWith('need:'))
    case 'manaDice':
      return step(t, 'manaDice')
    case 'react':
      return t.group === 'react'
    case 'dice':
      return !!t.dice
    case 'pool':
      return !!t.pool || !!t.manaDice
    case 'limit':
      return t.group === 'attack' && t.detail.includes('1/turn')
    case 'single':
      return t.group === 'attack'
  }
}

/** Each sheet play the board lacks, or offers without one of its options. */
function missing(sheet: NimbleSheet, level: number, summonAll = false): string[] {
  return withSheet(character(sheet, 'nimble', level), () => {
    if (summonAll) {
      const summons = g.useNimbleSummons!() as never as ReturnType<typeof useNimbleSummons>
      for (const a of summons.available.value) addSummon(sheet, level, a.id, { ignoreCap: true })
    }
    const plays = sheetPlays(sheet)
    const tiles = (g.useBattleActions!() as never as ReturnType<typeof useBattleActions>).actions
      .value
    const named = (p: Play) =>
      tiles.filter((t) => t.name === p.name || abilityBaseName(t.name) === abilityBaseName(p.name))
    return plays.flatMap((p) => {
      const found = named(p)
      if (!found.length) return [`${p.from}: ${p.name}`]
      if (p.needs.includes('single') && found.length > 1) return [`${p.from}: ${p.name} (twice)`]
      return p.needs
        .filter((n) => !found.some((t) => hasNeed(t, n)))
        .map((n) => `${p.from}: ${p.name} (${n})`)
    })
  })
}

/** The hero at `level`, and at 7 with every pool option and every utility spell of its schools. */
interface Hero {
  label: string
  level: number
  sheet: NimbleSheet
  summonAll?: boolean
}

function heroes(cls: ClassDef): Hero[] {
  const out: Hero[] = []
  const subs = cls.subclasses.length ? cls.subclasses : [{ slug: '', name: '' }]
  for (const sub of subs)
    for (const level of [1, 2, 5, 7]) {
      if (sub !== subs[0] && level < 5) continue
      const sheet = build(cls)
      levelTo(sheet, level, sub.slug)
      out.push({ label: `${cls.name} ${sub.name} L${level}`, level, sheet })
    }
  for (const sub of subs) {
    const sheet = build(cls)
    levelTo(sheet, 7, sub.slug)
    const have = new Set(sheet.abilities.map((a) => a.name))
    for (const pool of cls.pools)
      for (const o of pool.options)
        if (!have.has(o.name)) sheet.abilities.push({ name: o.name, src: pool.name, desc: o.desc })
    const schools = new Set<string>(sheet.spells.schools)
    sheet.spells.utility = SPELLS.filter((s) => s.utility && schools.has(s.school)).map(
      (s) => s.name,
    )
    sheet.resource.count = Math.max(sheet.resource.count, 3)
    out.push({ label: `${cls.name} ${sub.name} L7 all options`, level: 7, sheet, summonAll: true })
    const own = structuredClone(sheet)
    own.ownDice = true
    out.push({ label: `${cls.name} ${sub.name} L7 all options, own dice`, level: 7, sheet: own })
  }
  return out
}

describe('the battle board offers everything the Nimble sheet did', () => {
  for (const cls of NIMBLE_CLASSES)
    it(cls.name, () => {
      const gaps = heroes(cls).flatMap((h) =>
        missing(h.sheet, h.level, h.summonAll).map((m) => `${h.label} · ${m}`),
      )
      if (process.env.PARITY_OUT) appendFileSync(process.env.PARITY_OUT, gaps.join('\n') + '\n')
      expect([...new Set(gaps)]).toEqual([])
    })
})

/** The board's tiles for `sheet`, used through `play`, with the sheet read back afterwards. */
function onBoard(
  sheet: NimbleSheet,
  level: number,
  play: (tile: (name: string) => BattleTile, tiles: () => BattleTile[]) => void,
) {
  withSheet(character(sheet, 'nimble', level), () => {
    const board = g.useBattleActions!() as never as ReturnType<typeof useBattleActions>
    play(
      (name) => {
        const t = board.actions.value.find((x) => x.name === name)
        if (!t) throw new Error(`no tile ${name}`)
        return t
      },
      () => board.actions.value,
    )
  })
}

function hero(slug: string, level: number, extra: string[] = [], drop: string[] = [], sub = 0) {
  const cls = NIMBLE_CLASSES.find((c) => c.slug === slug)!
  const sheet = build(cls)
  levelTo(sheet, level, cls.subclasses[sub]!.slug)
  sheet.abilities = sheet.abilities.filter((a) => !drop.includes(a.name))
  for (const name of extra) {
    const o = cls.pools.flatMap((p) => p.options).find((x) => x.name === name)!
    sheet.abilities.push({ name: o.name, src: 'test', desc: o.desc })
  }
  syncWornArmor(sheet, level)
  return sheet
}

describe('the new board tiles do what the sheet did', () => {
  it('works an armor invention and its upgrades only while it is worn', () => {
    const sheet = hero('artificer', 2, [
      'Aethertuned Jerkin',
      'Manaforged Plate',
      'Aethertuned Jerkin: Chronoshard Modulator',
      'Manaforged Plate: Ablative Coating',
    ])
    sheet.resource.count = 2
    const PLATE = 'Wear the Manaforged Plate'
    const JERKIN = 'Wear the Aethertuned Jerkin'
    const wear = (name: string) => wearItem(sheet, sheet.inventory.find((i) => i.name === name)!, 2)
    const check = (plate: string, jerkin: string) =>
      onBoard(sheet, 2, (tile, tiles) => {
        const like = (re: RegExp) => tiles().find((t) => re.test(t.name))!
        const nimble = g.useNimbleActions!() as never as ReturnType<typeof useNimbleActions>
        const why = (name: string) => nimble.inventions.value.find((i) => i.name === name)!.why
        const off = (t: BattleTile, reason: string) =>
          reason ? expect(t.unavailable).toBe(reason) : expect(t.unavailable).not.toMatch(/^Wear/)
        off(tile('Manaforged Plate'), plate)
        off(like(/Autoshields/), plate)
        off(like(/Ablative Coating/), plate)
        off(tile('Aethertuned Jerkin'), jerkin)
        off(like(/Chronoshard Modulator/), jerkin)
        if (plate) expect(why('Manaforged Plate')).toBe(plate)
        if (jerkin) expect(why('Aethertuned Jerkin')).toBe(jerkin)
      })
    expect(sheet.inventory.find((i) => i.worn)?.name).toBe('Manaforged Plate')
    check('', JERKIN)
    wear('Aethertuned Jerkin')
    check(PLATE, '')
    expect(operateInvention(sheet, 2, 'Manaforged Plate', 2)).toBe(
      'Manaforged Plate: Wear the Manaforged Plate first.',
    )
    expect(sheet.resource.count).toBe(2)
    wear('Aethertuned Jerkin')
    check(PLATE, JERKIN)
  })

  it('readies Mana Dice on the Jerkin tile itself and rides the Jerkin on a Defend', () => {
    const sheet = hero('artificer', 2, ['Aethertuned Jerkin'], ['Manabolt Cannon'])
    sheet.resource.count = 2
    onBoard(sheet, 2, (tile, tiles) => {
      expect(tiles().some((t) => /^(Ready|Roll) Mana Dice$/.test(t.name))).toBe(false)
      expect(tile('Aethertuned Jerkin').unavailable).toBe('')
      const step = tileSteps(tile('Aethertuned Jerkin')).find((x) => x.key === 'manaDice')!
      expect(step.text).toBe('0d4')
      step.set(2)
      expect(tileSteps(tile('Aethertuned Jerkin'))[0]!.hint).toBe('Mana Dice: 2 / 2 available')
      expect(tileSteps(tile('Aethertuned Jerkin'))[0]!.top).toBe(2)
      expect(tile('Thunder Gauntlets').manaDice?.at).toBe(2)
      const nimble = g.useNimbleActions!() as never as ReturnType<typeof useNimbleActions>
      expect(nimble.readied.value).toBe(2)
      expect(tile('Thunder Gauntlets').dice).toContain('+2d4')
      const jerkin = tile('Aethertuned Jerkin')
      expect(jerkin.group).toBe('react')
      jerkin.use()
      expect(sheet.reactionsUsed).toContain('Defend')
      expect(sheet.resource.count).toBe(0)
      expect(tile('Thunder Gauntlets').manaDice?.at).toBe(0)
    })
  })

  it('holds a powered tile at 0 dice in Ready now with its stepper, and works Tethercoil by mode', () => {
    const inventor = NIMBLE_CLASSES.find((c) => c.slug === 'artificer')!.subclasses.findIndex(
      (x) => x.slug === 'inventor',
    )
    const sheet = hero('artificer', 5, [], [], inventor)
    sheet.resource.count = 3
    onBoard(sheet, 5, (tile, tiles) => {
      expect(tile('Tethercoil').unavailable).toBe('Add a Mana Die')
      expect(tile('Tethercoil').stepFix).toBe(true)
      const ready = sectionsFor(tiles(), 'ready', '', true).flatMap((x) => x.actions)
      expect(ready.map((t) => t.name)).toContain('Tethercoil')
      tileSteps(tile('Tethercoil'))
        .find((x) => x.key === 'manaDice')!
        .set(2)
      expect(tile('Thunder Gauntlets').manaDice?.at).toBe(2)
      tile('Thunder Gauntlets').manaDice!.set(1)
      expect(tile('Tethercoil').unavailable).toBe('')
      const before = sheet.actionsSpent
      tile('Tethercoil')
        .choices!.find((c) => c.key === 'tether')!
        .use()
      expect(sheet.actionsSpent).toBe(before + 1)
      expect(sheet.resource.count).toBe(2)
    })
  })

  it('flips a malfunction switch for a player rolling their own dice', () => {
    const sheet = hero('artificer', 2)
    sheet.ownDice = true
    onBoard(sheet, 2, (tile) => {
      tile('Manabolt Cannon: Inoperable').use()
      expect(sheet.malfunctions).toContain('Manabolt Cannon')
      expect(tile('Manabolt Cannon').unavailable).toBe('Inoperable')
    })
  })

  it('spends a Zephyr move from its resource', () => {
    const cls = NIMBLE_CLASSES.find((c) => c.slug === 'zephyr')!
    const sheet = hero(
      'zephyr',
      7,
      cls.pools[0]!.options.map((o) => o.name),
    )
    sheet.resource.count = 2
    onBoard(sheet, 7, (_tile, tiles) => {
      const move = tiles().find((t) => t.key.startsWith('move:') && t.unavailable === '')!
      move.use()
      expect(sheet.resource.count).toBeLessThan(2)
    })
  })

  it('rages and spends a Fury Die from the board', () => {
    const sheet = hero('berserker', 2)
    onBoard(sheet, 2, (tile) => {
      tile('Rage').use()
      expect(sheet.resource.active).toBe(true)
      expect(tile('End Rage').unavailable).toBe('')
      tile('Spend a Fury Die').choices![0]!.use()
      expect(sheet.resource.rolls).toHaveLength(0)
    })
  })

  it('rolls and expends Judgment Dice', () => {
    const sheet = hero('oathsworn', 2)
    onBoard(sheet, 2, (tile) => {
      tile('Roll Judgment Dice').use()
      expect(sheet.resource.rolls.length).toBeGreaterThan(0)
      tile('Expend Judgment Dice').use()
      expect(sheet.resource.rolls).toHaveLength(0)
    })
  })

  it('casts a utility spell, paying its action in combat', () => {
    const sheet = hero('mage', 2)
    sheet.spells.utility = ['Light']
    sheet.inEncounter = true
    sheet.turnActive = true
    onBoard(sheet, 2, (tile) => {
      const before = sheet.actionsSpent
      tile('Light').use()
      expect(sheet.actionsSpent).toBe(before + 1)
    })
  })

  it("plays Swiftstrike from its one attack tile, with the maneuver's resource and 1/turn", () => {
    const sheet = hero('zephyr', 2)
    sheet.inEncounter = true
    sheet.turnActive = true
    sheet.resource.count = 2
    onBoard(sheet, 2, (tile, tiles) => {
      expect(tiles().filter((t) => t.name === 'Swiftstrike')).toHaveLength(1)
      const strike = tile('Swiftstrike')
      expect(strike.group).toBe('attack')
      expect(strike.detail).toContain('1/turn')
      expect(strike.pool).toBeDefined()
      expect(strike.unavailable).toBe('')
      strike.use()
      expect(sheet.resource.count).toBe(1)
      expect(tile('Swiftstrike').unavailable).toBe('Maneuver used this turn')
      expect(tile('Windstep').unavailable).toBe('A maneuver already this turn')
    })
  })
})
