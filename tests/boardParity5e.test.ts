// Board parity for 5e: what the sheet's Attacks, Spells, Actions, Reactions, Resources,
// Companions and Wild Shape panels let a player do (their composables and rules) has a tile on
// the battle board (useBattleDnd5eActions), with its options: grips and riders, how a spell is
// cast, a pool's amounts, a resource's slot levels. A martial, a caster, a Wild Shape druid, a
// Font of Magic sorcerer, a companion ranger and a summoning wizard.
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { BattleTile } from '../composables/useBattleActions'
import { tileSteps } from '../utils/battleActions'
import type { Dnd5eSheet } from '../types/sheets'
import { newTurn, spendUses, usesLeft } from '../utils/dnd5ePlay'
import { SORCERY_POINTS, slotsMax } from '../utils/dnd5eSpells'
import { storableSpells, storeSpell } from '../utils/dnd5eArtificer'
import { summonDef } from '../data/dnd5e/summons'
import { summonFromFeature } from '../utils/dnd5eSummons'
import { character, withSheet } from './helpers/board'
import { build, data, levelTo } from './helpers/dnd5e'

const g = globalThis as unknown as Record<string, (...a: unknown[]) => never>
const dir = join(import.meta.dirname, '..', 'data', 'dnd5e', 'generated')
const extra = Object.fromEntries(
  ['masteries', 'conditions'].map((s) => [
    s,
    JSON.parse(readFileSync(join(dir, `${s}.json`), 'utf8')),
  ]),
)

type Need = 'grips' | 'castWith' | 'choices' | 'amount'
interface Play {
  name: string
  from: string
  needs: Need[]
}

/** The sheet's plays, from its composables and the rules its panels call. */
function sheetPlays(sheet: Dnd5eSheet): Play[] {
  const attacks = g.useDnd5eAttacks!() as ReturnType<typeof useDnd5eAttacks>
  const casting = g.useDnd5eCasting!() as ReturnType<typeof useDnd5eCasting>
  const reactions = g.useDnd5eReactions!() as ReturnType<typeof useDnd5eReactions>
  const acting = g.useDnd5eActions!() as ReturnType<typeof useDnd5eActions>
  const summons = g.useDnd5eSummons!() as ReturnType<typeof useDnd5eSummons>
  const out: Play[] = []
  const add = (name: string, from: string, needs: (Need | false)[] = []) =>
    out.push({ name, from, needs: needs.filter((n): n is Need => !!n) })
  for (const c of attacks.cards.value)
    add(c.plan.name, 'weapon', [
      (Object.values(c.canGrip).some(Boolean) || attacks.ridersOf(c).some((r) => r.fits)) &&
        'grips',
    ])
  for (const r of casting.spells.value.filter((x) => !x.book))
    add(r.name, 'spell', [casting.options(r).length > 1 && 'castWith'])
  for (const e of [
    ...attacks.abilities.value,
    ...acting.usable.value,
    ...attacks.riders.value,
    ...reactions.shown.value,
  ])
    add(e.name, 'feature', [!!e.rule?.pool && usesLeft(sheet, e.resource ?? '') > 0 && 'amount'])
  for (const r of reactions.attacks.value) add(r.name, 'reaction attack')
  for (const m of reactions.meet.value) add(m.ac ? `${m.name} +${m.ac}` : m.name, 'reaction')
  for (const v of summons.views.value) {
    for (const a of v.actions.filter((x) => x.cost !== 'reaction'))
      add(`${v.summon.name}: ${a.name}`, 'companion action')
    if (summons.tricks(v).split) add(`${v.summon.name}: Split in two`, 'trick')
  }
  for (const m of summons.makers.value) add(`Make ${m.def.name}`, 'companion maker')
  for (const f of sheet.beastForms ?? []) add(`Wild Shape: ${f.name}`, 'wild shape')
  const has = (name: string) => sheet.resources?.some((r) => r.name === name)
  if (has(SORCERY_POINTS) && slotsMax(sheet).some((n) => n > 0)) {
    add('Font of Magic: slot → points', 'font of magic', ['amount'])
    add('Font of Magic: points → slot', 'font of magic', ['amount'])
  }
  if (has('Magical Cunning')) add('Magical Cunning', 'resource')
  if (has('Arcane Recovery')) add('Arcane Recovery', 'resource')
  return out
}

function hasNeed(t: BattleTile, need: Need): boolean {
  if (need === 'grips') return !!t.grips?.length
  if (need === 'castWith' || need === 'amount') return tileSteps(t).some((x) => x.key === need)
  return !!t.choices?.length
}

function missing(sheet: Dnd5eSheet, level: number, setup?: () => void): string[] {
  return withSheet(character(sheet, 'dnd5e', level), () => {
    const api = g.provideDnd5eSheet!() as ReturnType<typeof provideDnd5eSheet>
    api.data.value = { ...data, ...extra } as never
    g.provideDnd5eCasting!(api)
    setup?.()
    const plays = sheetPlays(sheet)
    const tiles = (g.useBattleDnd5eActions!() as ReturnType<typeof useBattleDnd5eActions>).actions
      .value
    return plays.flatMap((p) => {
      const found = tiles.filter((t) => t.name === p.name)
      if (!found.length) return [`${p.from}: ${p.name}`]
      return p.needs
        .filter((n) => !found.some((t) => hasNeed(t, n)))
        .map((n) => `${p.from}: ${p.name} (${n})`)
    })
  })
}

function hero(slug: string, level: number, subclass?: string) {
  const { sheet } = build(slug, undefined, undefined, subclass)
  levelTo(sheet, 1, level, subclass)
  return sheet
}

describe('the battle board offers everything the 5e sheet did', () => {
  const cases: [string, () => Dnd5eSheet, number][] = [
    ['Fighter 5', () => hero('fighter', 5, 'battle-master'), 5],
    ['Wizard 5', () => hero('wizard', 5), 5],
    ['Sorcerer 5', () => hero('sorcerer', 5), 5],
    ['Warlock 5', () => hero('warlock', 5), 5],
    [
      'Druid 5 with a form',
      () => {
        const s = hero('druid', 5)
        s.beastForms = [
          {
            name: 'Wolf',
            cr: '1/4',
            ac: 12,
            speed: '40 ft',
            attacks: [{ name: 'Bite', bonus: 4, damage: '1d6+2', type: 'Piercing' }],
          },
        ]
        return s
      },
      5,
    ],
    ['Ranger 5', () => hero('ranger', 5, 'beast-master'), 5],
    ['Monk 5', () => hero('monk', 5), 5],
    ['Paladin 5', () => hero('paladin', 5), 5],
    ['Bard 5', () => hero('bard', 5), 5],
  ]
  for (const [label, make, level] of cases)
    it(label, () => {
      const sheet = make()
      const summons = () => {
        const api = g.useDnd5eSummons!() as ReturnType<typeof useDnd5eSummons>
        for (const m of api.makers.value) if (!m.why) api.make(m.def)
      }
      const gaps = missing(sheet, level, summons)
      if (process.env.PARITY_OUT)
        appendFileSync(process.env.PARITY_OUT, gaps.map((x) => `${label} · ${x}`).join('\n') + '\n')
      expect(gaps).toEqual([])
    })
})

function board5e<T>(
  sheet: Dnd5eSheet,
  level: number,
  play: (b: ReturnType<typeof useBattleDnd5eActions>) => T,
): T {
  return withSheet(character(sheet, 'dnd5e', level), () => {
    const api = g.provideDnd5eSheet!() as ReturnType<typeof provideDnd5eSheet>
    api.data.value = { ...data, ...extra } as never
    g.provideDnd5eCasting!(api)
    return play(g.useBattleDnd5eActions!() as ReturnType<typeof useBattleDnd5eActions>)
  })
}

const tileOf = (b: ReturnType<typeof useBattleDnd5eActions>, name: string) =>
  b.actions.value.find((t) => t.name === name)!

function onTurn(sheet: Dnd5eSheet) {
  sheet.inEncounter = true
  sheet.turn = { ...newTurn(), active: true }
}

function withOwnDice<T>(fn: () => T): T {
  const was = g.useAuthStore
  g.useAuthStore = (() => ({
    user: { id: 'me' },
    profile: { own_dice: true },
    can: () => true,
  })) as never
  try {
    return fn()
  } finally {
    g.useAuthStore = was
  }
}

describe('5e board review fixes', () => {
  it('a read-only board changes nothing', () => {
    const sorcerer = hero('sorcerer', 5)
    spendUses(sorcerer, SORCERY_POINTS, 2)
    const before = JSON.stringify(sorcerer)
    board5e(sorcerer, 5, (b) => {
      ;(g.useSheet!() as unknown as { canEdit: { value: boolean } }).canEdit.value = false
      tileOf(b, 'Font of Magic: slot → points').use()
    })
    expect(JSON.stringify(sorcerer)).toBe(before)
  })

  it('Font of Magic: creating a slot takes the Bonus Action', () => {
    const sorcerer = hero('sorcerer', 5)
    onTurn(sorcerer)
    board5e(sorcerer, 5, (b) => {
      const points = usesLeft(sorcerer, SORCERY_POINTS)
      tileOf(b, 'Font of Magic: points → slot').use()
      expect(usesLeft(sorcerer, SORCERY_POINTS)).toBe(points - 2)
      expect(sorcerer.turn!.bonus).toBe(false)
      expect(tileOf(b, 'Font of Magic: points → slot').unavailable).toBe('Bonus Action used')
      tileOf(b, 'Font of Magic: points → slot').use()
      expect(usesLeft(sorcerer, SORCERY_POINTS)).toBe(points - 2)
    })
  })

  it('Arcane Recovery: several slots in one use, and not mid-encounter', () => {
    const wizard = hero('wizard', 5)
    wizard.slotsUsed = [1, 1]
    board5e(wizard, 5, (b) => {
      const t = tileOf(b, 'Arcane Recovery')
      expect(t.choices).toBeUndefined()
      expect(t.grips!.filter((x) => x.on).map((x) => x.short)).toEqual(['L1', 'L2'])
      expect(t.unavailable).toBe('')
      t.use()
    })
    expect(wizard.slotsUsed).toEqual([0, 0])
    expect(usesLeft(wizard, 'Arcane Recovery')).toBe(0)
    const fighting = hero('wizard', 5)
    fighting.slotsUsed = [1]
    onTurn(fighting)
    board5e(fighting, 5, (b) => {
      expect(tileOf(b, 'Arcane Recovery').unavailable).toMatch(/^Not during an encounter/)
      tileOf(b, 'Arcane Recovery').use()
    })
    expect(fighting.slotsUsed).toEqual([1])
  })

  it('Spell-Storing Item: casts from the item only, and waits for manual dice', () => {
    const { sheet } = build('artificer')
    levelTo(sheet, 1, 11)
    const cure = storableSpells(data.spells).find((d) => d.slug === 'cure-wounds')!
    storeSpell(sheet, 11, cure)
    if (!sheet.spells?.some((r) => r.slug === 'cure-wounds'))
      sheet.spells = [
        ...(sheet.spells ?? []),
        { slug: 'cure-wounds', name: 'Cure Wounds', level: 1, from: 'Artificer', ability: 'INT' },
      ]
    const uses = sheet.storedSpell!.uses
    board5e(sheet, 11, (b) => {
      const casting = g.useDnd5eCasting!() as ReturnType<typeof useDnd5eCasting>
      const ref = casting.spells.value.find((r) => r.slug === 'cure-wounds')!
      const slot = casting.options(ref).find((o) => o.kind === 'slot' && o.level === 2)!
      casting.choose(ref, slot.key)
      tileOf(b, 'Spell-Storing Item: Cure Wounds').use()
    })
    expect(sheet.slotsUsed ?? []).toEqual(expect.not.arrayContaining([1]))
    expect(sheet.storedSpell!.uses).toBe(uses - 1)
    withOwnDice(() =>
      board5e(sheet, 11, (b) => {
        tileOf(b, 'Spell-Storing Item: Cure Wounds').use()
        expect(b.prompt.value).not.toBe('')
        expect(sheet.storedSpell!.uses).toBe(uses - 1)
        b.submitDice([3, 3])
        expect(sheet.storedSpell!.uses).toBe(uses - 2)
      }),
    )
  })

  it('a companion’s action waits for manual dice (Steel Defender Repair)', () => {
    const { sheet } = build('artificer', undefined, undefined, 'battle-smith')
    levelTo(sheet, 1, 3, 'battle-smith')
    summonFromFeature(sheet, 3, summonDef('steel-defender')!)
    sheet.summons![0]!.hp = 1
    const repair = 'Steel Defender: Repair'
    const left = usesLeft(sheet, repair)
    withOwnDice(() =>
      board5e(sheet, 3, (b) => {
        tileOf(b, 'Steel Defender: Repair').use()
        expect(b.prompt.value).not.toBe('')
        expect(usesLeft(sheet, repair)).toBe(left)
        b.submitDice([4, 4])
        expect(usesLeft(sheet, repair)).toBe(left - 1)
      }),
    )
  })
})

describe('the new 5e tiles do what the sheet did', () => {
  it('turns a spell slot into Sorcery Points', () => {
    const sorcerer = hero('sorcerer', 5)
    spendUses(sorcerer, SORCERY_POINTS, 2)
    withSheet(character(sorcerer, 'dnd5e', 5), () => {
      const api = g.provideDnd5eSheet!() as ReturnType<typeof provideDnd5eSheet>
      api.data.value = { ...data, ...extra } as never
      g.provideDnd5eCasting!(api)
      const tiles = (g.useBattleDnd5eActions!() as ReturnType<typeof useBattleDnd5eActions>).actions
      const before = usesLeft(sorcerer, SORCERY_POINTS)
      tiles.value.find((t) => t.name === 'Font of Magic: slot → points')!.use()
      expect(usesLeft(sorcerer, SORCERY_POINTS)).toBe(before + 1)
    })
  })
})
