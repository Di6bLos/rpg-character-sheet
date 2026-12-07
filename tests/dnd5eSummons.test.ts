// 5e companions and summons (data/dnd5e/summons.ts, utils/dnd5eSummons.ts and
// utils/dnd5eSummonRules.ts): every stat block names a feature or spell in the data, the numbers
// scale with the hero and the spell as the books say, making, commanding and ending them, and
// the play choices (utils/dnd5eChoices.ts, utils/dnd5eChoiceEdit.ts) that record and apply.
import { describe, expect, it } from 'vitest'
import { DND5E_SUMMONS, FAMILIAR_FORMS, summonDef } from '../data/dnd5e/summons'
import type { Dnd5eSheet } from '../types/sheets'
import { DND5E_PLAY_CHOICES, buildPick } from '../utils/dnd5eChoices'
import { choiceOptions, rechoose } from '../utils/dnd5eChoiceEdit'
import { heroEntries } from '../utils/dnd5eFeatures'
import {
  beginEncounter,
  defensesNow,
  endConcentration,
  endEncounter,
  longRest,
  saveRow,
  shortRest,
  skillRow,
  speedNow,
  startTurn,
  usesLeft,
} from '../utils/dnd5ePlay'
import {
  animateDeadCount,
  changeSummonHp,
  createUndeadCount,
  dropConcentration,
  featureSummons,
  makeSummon,
  reassertUndead,
  reviveSummon,
  setSummonKind,
  setSummonLook,
  setSummonPick,
  summonAct,
  summonAttack,
  summonFromFeature,
  summonFromSpell,
  summonMultiattack,
  summonView,
} from '../utils/dnd5eSummons'
import { syncSummonRows } from '../utils/initiative'
import { addEffect } from '../utils/dnd5eEffects'
import { build, data, levelTo } from './helpers/dnd5e'

const rolls = (...values: number[]) => {
  let i = 0
  return () => (values[i++ % values.length]! - 0.5) / 20
}

function hero(cls: string, sub: string | undefined, level: number): Dnd5eSheet {
  const { sheet } = build(cls)
  if (level > 1) levelTo(sheet, 1, level, sub)
  return sheet
}

const spell = (slug: string) => data.spells.find((x) => x.slug === slug)!

describe('5e summon stat blocks name the data', () => {
  const features = new Set(
    [...data.classes.flatMap((c) => c.features), ...data.subclasses.flatMap((s) => s.features)].map(
      (f) => f.name,
    ),
  )
  const spells = new Set(data.spells.map((s) => s.slug))
  it.each(DND5E_SUMMONS.map((d) => [d.id, d] as const))('%s', (_, d) => {
    if ('feature' in d.from) {
      expect(features.has(d.from.feature)).toBe(true)
      expect(data.classes.some((c) => c.slug === (d.from as { cls: string }).cls)).toBe(true)
    } else {
      expect(spells.has(d.from.spell)).toBe(true)
      expect(spell(d.from.spell).level).toBe(d.from.level)
    }
    for (const a of d.attacks)
      for (const k of a.kinds ?? []) expect(d.kinds?.map((x) => x.name)).toContain(k)
  })

  it('reads the features the upgrades and familiar forms name', () => {
    const names = [
      'Extra Attack',
      'Arcane Jolt',
      'Improved Defender',
      'Explosive Cannon',
      'Fortified Position',
      'Strange Modifications',
      'Macabre Modifications',
      'Refined Reanimation',
      'Improved Reanimation',
      'Exceptional Training',
      'Bestial Fury',
      'Share Spells',
      'Vestige Power',
      'Vestige Recovery',
      'Semblance of Life',
      'Undead Thralls',
      'Death’s Master',
      'Necromancy Spellbook',
      'Wild Companion',
      'Durable Summons',
      'Splintered Summons',
      'Phantasmal Creatures',
      'Fey Reinforcements',
      'Create Thrall',
      'Dragon Companion',
    ]
    for (const n of names) expect(features.has(n), n).toBe(true)
    const options = new Set(data.options.flatMap((g) => g.entries.map((e) => e.slug)))
    for (const o of ['pact-of-the-chain', 'investment-of-the-chain-master'])
      expect(options.has(o), o).toBe(true)
    expect(data.feats.some((f) => f.slug === 'familiar-friend')).toBe(true)
    for (const f of FAMILIAR_FORMS)
      for (const n of f.needs?.split('|') ?? [])
        expect(options.has(n) || features.has(n), n).toBe(true)
  })

  it('finds the familiar forms Find Familiar names in its SRD text', () => {
    const plain = (t: string | undefined) =>
      (t ?? '').replace(/\*\*\s*\*\*/g, ' ').replace(/\*/g, '')
    const text = plain(spell('find-familiar').text)
    for (const f of FAMILIAR_FORMS.filter((x) => !x.needs)) expect(text).toContain(f.name)
    const chain = data.options.flatMap((g) => g.entries).find((e) => e.slug === 'pact-of-the-chain')
    for (const f of FAMILIAR_FORMS.filter((x) => x.needs?.includes('pact-of-the-chain')))
      expect(plain(chain?.text)).toContain(f.name)
  })

  it('reads the phrases the stat blocks rest on from the data', () => {
    const sub = (slug: string, name: string) =>
      data.subclasses.find((s) => s.slug === slug)!.features.find((f) => f.name === name)!.summary
    expect(sub('battle-smith', 'Steel Defender')).toMatch(
      /AC 12 \+ INT, HP 5 \+ 5 × Artificer level/,
    )
    expect(sub('artillerist', 'Eldritch Cannon')).toMatch(/AC 18, HP 5 × Artificer level/)
    expect(sub('reanimator', 'Reanimated Companion')).toMatch(
      /AC 10 \+ INT, HP 5 \+ 5× Artificer level/,
    )
    expect(sub('vestige-patron', 'Vestige Companion')).toMatch(
      /AC 13 \+ CHA, HP 4 \+ 4 × Warlock level/,
    )
    expect(sub('beast-master', 'Bestial Fury')).toMatch(/twice/)
    expect(spell('summon-undead').summary).toMatch(
      /AC 11 \+ spell level, 30 HP \(Skeletal 20\) \+10 per level above 3/,
    )
    expect(spell('summon-construct').summary).toMatch(/40 HP \+15 per level above 4/)
    expect(spell('find-steed').text).toMatch(
      /\*\*AC\*\* 10 \+ 1 per spell level \*\*HP\*\* 5 \+ 10 per spell level/,
    )
    expect(spell('summon-dragon').text).toMatch(
      /\*\*AC\*\* 14 \+ the spell’s level \*\*HP\*\* 50 \+ 10 for each spell level above 5/,
    )
    expect(spell('giant-insect').text).toMatch(/\*\*HP\*\* 30 \+ 10 for each spell level above 4/)
    expect(spell('animate-dead').higherLevel).toMatch(
      /two additional Undead creatures for each spell slot level above 3/,
    )
  })
})

describe('feature companions scale with the hero', () => {
  it('builds a Battle Smith 3’s Steel Defender from INT and Artificer level', () => {
    const s = hero('artificer', 'battle-smith', 3)
    expect(featureSummons(s, 3).map((d) => d.id)).toContain('steel-defender')
    expect(summonFromFeature(s, 3, summonDef('steel-defender')!)).toMatch(/Steel Defender arrives/)
    const m = s.summons![0]!
    const int = Math.floor((s.abilities.INT - 10) / 2)
    expect(m).toMatchObject({ ac: 12 + int, hpMax: 5 + 5 * 3, combatant: true })
    const v = summonView(s, 3, m)!
    expect(v.attacks[0]).toMatchObject({ name: 'Force-Empowered Rend', bonus: int + 2 })
    expect(v.attacks[0]!.damage).toBe(`1d8 ${int + 2 >= 0 ? '+' : '−'} ${Math.abs(int + 2)} Force`)
    expect(v.saves.find((x) => x.ability === 'STR')!.bonus).toBe(2 + 2)
    expect(v.command).toBe('bonus')
    expect(v.attackSwap).toBe(false)
    // The defender's options leave the Actions and Attacks panels (the Companions panel has them).
    const entries = heroEntries(s, 3, data as never)
    const left = entries.filter((e) => e.name.startsWith('Steel Defender') && !e.rule?.skip)
    expect(left).toEqual([])
    expect(entries.some((e) => e.name.startsWith('Steel Defender') && e.attack)).toBe(false)
  })

  it('trades an attack for the Rend from Extra Attack and adds Arcane Jolt at 9', () => {
    const s = hero('artificer', 'battle-smith', 9)
    summonFromFeature(s, 9, summonDef('steel-defender')!)
    const v = summonView(s, 9, s.summons![0]!)!
    expect(v.attackSwap).toBe(true)
    expect(v.actions.find((a) => a.name === 'Arcane Jolt')?.roll).toBe('2d6 Force')
    expect(s.summons![0]!.hpMax).toBe(50)
  })

  it('commands the defender with the Bonus Action, once a turn', () => {
    const s = hero('artificer', 'battle-smith', 3)
    summonFromFeature(s, 3, summonDef('steel-defender')!)
    beginEncounter(s)
    startTurn(s, 3)
    const m = s.summons![0]!
    const key = summonView(s, 3, m)!.attacks[0]!.key
    const r = summonAttack(s, 3, m.id, key, { target: { ac: 10 }, rng: rolls(15, 4) })
    expect(r.line).toMatch(/to hit vs AC 10/)
    expect(s.turn!.bonus).toBe(false)
    expect(summonAttack(s, 3, m.id, key).line).toMatch(/Acted this turn/)
  })

  it('repairs the defender with the Repair uses', () => {
    const s = hero('artificer', 'battle-smith', 3)
    summonFromFeature(s, 3, summonDef('steel-defender')!)
    const m = s.summons![0]!
    changeSummonHp(s, 3, m.id, -10)
    const repair = summonView(s, 3, m)!.actions.find((a) => a.name === 'Repair')!
    expect(summonAct(s, 3, m.id, repair.key, rolls(8, 8))).toMatch(/Repair heals/)
    expect(usesLeft(s, 'Steel Defender: Repair')).toBe(2)
  })

  it('keeps a downed defender to revive with a slot', () => {
    const s = hero('artificer', 'battle-smith', 3)
    summonFromFeature(s, 3, summonDef('steel-defender')!)
    const m = s.summons![0]!
    expect(changeSummonHp(s, 3, m.id, -99)).toMatch(/is down/)
    expect(s.summons).toHaveLength(1)
    expect(reviveSummon(s, 3, m.id)).toMatch(/returns with all 20 HP/)
    expect(s.slotsUsed?.[0]).toBe(1)
  })

  it('builds the Eldritch Cannon with its use, then a slot; Explosive Cannon adds 1d8', () => {
    const s = hero('artificer', 'artillerist', 9)
    const def = summonDef('eldritch-cannon')!
    expect(summonFromFeature(s, 9, def)).toMatch(/Eldritch Cannon arrives \(AC 18, 45 HP\)/)
    expect(usesLeft(s, 'Eldritch Cannon')).toBe(0)
    const v = summonView(s, 9, s.summons![0]!)!
    expect(v.attacks.map((a) => a.name)).toEqual(['Force Ballista', 'Flamethrower'])
    expect(v.attacks[0]!.damage).toBe('2d8 Force + 1d8 Force')
    expect(v.actions.map((a) => a.name)).toEqual(['Protector', 'Detonate'])
    expect(summonFromFeature(s, 9, def)).toMatch(/At the max/)
    s.summons = []
    expect(summonFromFeature(s, 9, def, 'slot')).toMatch(/level 1 spell slot/)
    const ballista = summonView(s, 9, s.summons![0]!)!.attacks[0]!
    expect(ballista.bonus).toBe(summonView(s, 9, s.summons![0]!)!.attacks[0]!.bonus)
  })

  it('runs two cannons with Fortified Position', () => {
    const s = hero('artificer', 'artillerist', 15)
    const def = summonDef('eldritch-cannon')!
    summonFromFeature(s, 15, def)
    summonFromFeature(s, 15, def, 'slot')
    expect(s.summons).toHaveLength(2)
    expect(summonFromFeature(s, 15, def, 'slot')).toMatch(/At the max/)
  })

  it('gives the Reanimated Companion its modifications and ends it on a Long Rest', () => {
    const s = hero('artificer', 'reanimator', 9)
    summonFromFeature(s, 9, summonDef('reanimated-companion')!)
    const m = s.summons![0]!
    expect(m.hpMax).toBe(50)
    setSummonPick(s, m.id, 'mods', ['Ferocity', 'Gaunt'])
    const v = summonView(s, 9, m)!
    expect(v.attacks[0]!.damage).toMatch(/^1d6/)
    expect(v.speed).toBe('45 ft., Climb 45 ft.')
    expect(longRest(s, 9)).toMatch(/Reanimated Companion gone/)
    expect(s.summons).toHaveLength(0)
  })

  it('scales the Primal Companion with Ranger level and WIS, twice from Bestial Fury', () => {
    const s = hero('ranger', 'beast-master', 3)
    summonFromFeature(s, 3, summonDef('primal-companion')!)
    const wis = Math.floor((s.abilities.WIS - 10) / 2)
    const m = s.summons![0]!
    expect(m).toMatchObject({ kind: 'Beast of the Land', ac: 13 + wis, hpMax: 20 })
    expect(summonView(s, 3, m)!.attackSwap).toBe(true)
    levelTo(s, 3, 11, 'beast-master')
    setSummonKind(s, 11, m.id, 'Beast of the Sky')
    expect(m).toMatchObject({ kind: 'Beast of the Sky', hpMax: 4 + 4 * 11 })
    const v = summonView(s, 11, m)!
    expect(v.attacks[0]).toMatchObject({ times: 2 })
    expect(v.attacks[0]!.damage).toMatch(/^1d4 \+ \d+ Slashing/)
    expect(v.notes.join(' ')).toMatch(/Exceptional Training/)
  })

  it('lets one of the hero’s attacks command the beast', () => {
    const s = hero('ranger', 'beast-master', 5)
    summonFromFeature(s, 5, summonDef('primal-companion')!)
    beginEncounter(s)
    startTurn(s, 5)
    const m = s.summons![0]!
    const key = summonView(s, 5, m)!.attacks[0]!.key
    expect(summonAttack(s, 5, m.id, key, { swap: true, rng: rolls(12, 3) }).line).toMatch(
      /one of your attacks/,
    )
    expect(s.turn!.attacks).toBe(1)
    expect(s.turn!.bonus).toBe(true)
  })

  it('gives the vestige its type and shares its Resistance with Vestige Power', () => {
    const s = hero('warlock', 'vestige-patron', 6)
    summonFromFeature(s, 6, summonDef('vestige')!)
    const m = s.summons![0]!
    const cha = Math.floor((s.abilities.CHA - 10) / 2)
    expect(m).toMatchObject({ ac: 13 + cha, hpMax: 4 + 4 * 6 })
    setSummonKind(s, 6, m.id, 'Fiend')
    expect(summonView(s, 6, m)!.attacks[0]!.damage).toMatch(/Fire$/)
    expect(defensesNow(s, 6).resist).toContain('Fire')
    const swap = summonView(s, 6, m)!.actions.find((a) => a.name === 'Fiendish Swap')!
    summonAct(s, 6, m.id, swap.key)
    expect(summonView(s, 6, s.summons![0]!)!.actions[0]!.left).toBe(0)
    shortRest(s, 6)
    expect(summonView(s, 6, s.summons![0]!)!.actions[0]!.left).toBe(1)
  })
})

describe('summoning spells', () => {
  it('casts Summon Undead upcast: AC, HP and attacks by the slot', () => {
    const s = hero('wizard', 'necromancer', 6)
    s.summonPicks = { 'summon-undead': 'Skeletal' }
    expect(summonFromSpell(s, 6, spell('summon-undead'), 5, { slot: true })).toMatch(/arrives/)
    const m = s.summons![0]!
    const int = Math.floor((s.abilities.INT - 10) / 2)
    // Skeletal: 20 + 10 per level above 3; Undead Thralls: + INT + half the Wizard level.
    expect(m).toMatchObject({ ac: 16, hpMax: 20 + 20 + int + 3, concentration: 'summon-undead' })
    const v = summonView(s, 6, m)!
    expect(v.attacks[0]).toMatchObject({ name: 'Grave Bolt', times: 2 })
    expect(v.attacks[0]!.damage).toMatch(/^2d4 \+ 8 Necrotic \+ \d+ Necrotic$/)
    expect(endConcentration(s)).toBe('')
    s.concentration = { slug: 'summon-undead', name: 'Summon Undead', level: 5 }
    endConcentration(s)
    expect(s.summons).toHaveLength(0)
  })

  it('lets a spirit act once a round, free', () => {
    const s = hero('wizard', 'necromancer', 6)
    summonFromSpell(s, 6, spell('summon-undead'), 3)
    beginEncounter(s)
    startTurn(s, 6)
    const m = s.summons![0]!
    const key = summonView(s, 6, m)!.attacks[0]!.key
    summonAttack(s, 6, m.id, key, { rng: rolls(10, 2) })
    expect(s.turn!.bonus).toBe(true)
    expect(summonAttack(s, 6, m.id, key).line).toMatch(/Acted this round/)
  })

  it('calls a familiar with its form; Pact of the Chain forms need the pact', () => {
    const s = hero('wizard', undefined, 1)
    s.summonPicks = { 'find-familiar': 'Owl' }
    summonFromSpell(s, 1, spell('find-familiar'), 1)
    const m = s.summons![0]!
    expect(m).toMatchObject({ name: 'Owl familiar', ac: 11, hpMax: 1 })
    const v = summonView(s, 1, m)!
    expect(v.command).toBe('none')
    expect(v.attackSwap).toBe(false)
    s.summonPicks = { 'find-familiar': 'Imp' }
    summonFromSpell(s, 1, spell('find-familiar'), 1)
    expect(s.summons![0]!.kind).toBe('Bat')
  })

  it('scales Find Steed and Summon Dragon by the slot, and shares the dragon’s Resistance', () => {
    const s = hero('paladin', undefined, 9)
    summonFromSpell(s, 9, spell('find-steed'), 4)
    expect(s.summons![0]).toMatchObject({ ac: 14, hpMax: 45 })
    const w = hero('sorcerer', 'draconic-sorcery', 18)
    summonFromSpell(w, 18, spell('summon-dragon'), 6)
    const d = w.summons![0]!
    expect(d).toMatchObject({ ac: 20, hpMax: 60 })
    expect(summonView(w, 18, d)!.attacks.map((a) => [a.name, a.times])).toEqual([
      ['Rend', 3],
      ['Breath Weapon', 1],
    ])
    setSummonPick(w, d.id, 'share', ['Cold'])
    expect(defensesNow(w, 18).resist).toContain('Cold')
    expect(dropConcentration(w, 18, d.id)).toMatch(/Dragon Companion/)
    expect(endEncounter(w)).toMatch(/Draconic Spirit/)
  })

  it('raises more undead with Animate Dead at higher levels', () => {
    const s = hero('wizard', 'necromancer', 6)
    expect(animateDeadCount(s, 6, 3)).toBe(3)
    s.summonPicks = { 'animate-dead': 'Zombie' }
    summonFromSpell(s, 6, spell('animate-dead'), 3)
    expect(s.summons!.map((m) => m.name)).toEqual(['Zombie', 'Zombie 2', 'Zombie 3'])
    expect(s.summons![0]!.hpMax).toBe(15 + Math.floor((s.abilities.INT - 10) / 2) + 3)
    const v = summonView(s, 6, s.summons![0]!)!
    expect(v.attacks[0]).toMatchObject({ name: 'Slam', bonus: 3 })
  })

  it('ends a Short Rest’s summons and keeps the permanent ones', () => {
    const s = hero('wizard', undefined, 5)
    summonFromSpell(s, 5, spell('find-familiar'), 1)
    summonFromSpell(s, 5, spell('summon-undead'), 3)
    expect(shortRest(s, 5)).toMatch(/Undead Spirit \(Ghostly\) gone/)
    expect(s.summons!.map((m) => m.def)).toEqual(['find-familiar'])
  })
})

describe('spirit effects and Create Undead', () => {
  const mod = (s: Dnd5eSheet) => Math.floor((s.abilities.WIS - 10) / 2)

  it('scales a Conjure spell by the slot, rolls it free on every trigger, and ends it', () => {
    const s = hero('druid', undefined, 9)
    summonFromSpell(s, 9, spell('conjure-animals'), 5, { slot: true })
    const m = s.summons![0]!
    expect(m).toMatchObject({ hpMax: 0, ac: 0, combatant: false, concentration: 'conjure-animals' })
    const v = summonView(s, 9, m)!
    expect(v.attacks[0]).toMatchObject({ bonus: null, save: 'DEX', damage: '5d10 Slashing' })
    expect(v.line).toMatch(/pack/)
    beginEncounter(s)
    startTurn(s, 9)
    const key = v.attacks[0]!.key
    expect(summonAttack(s, 9, m.id, key, { rng: rolls(10) }).line).toMatch(/DEX save, \d+ Slashing/)
    expect(summonAttack(s, 9, m.id, key, { rng: rolls(10) }).damage).not.toBeNull()
    expect(s.turn!.bonus).toBe(true)
    expect(summonView(s, 9, m)).toMatchObject({ oncePerTurn: true, usedThisTurn: true })
    startTurn(s, 9)
    expect(summonView(s, 9, m)!.usedThisTurn).toBe(false)
    s.concentration = { slug: 'conjure-animals', name: 'Conjure Animals', level: 5 }
    endConcentration(s)
    expect(s.summons).toHaveLength(0)
    summonFromSpell(s, 9, spell('conjure-woodland-beings'), 4)
    expect(endEncounter(s)).toMatch(/Woodland Spirits/)
    expect(s.summons).toHaveLength(0)
  })

  it('upcasts the healing, temporary HP and extra damage the spirits give', () => {
    const s = hero('druid', undefined, 17)
    summonFromSpell(s, 17, spell('conjure-minor-elementals'), 6)
    expect(summonView(s, 17, s.summons![0]!)!.actions[0]!.roll).toMatch(/^4d8 /)
    const c = hero('cleric', undefined, 17)
    summonFromSpell(c, 17, spell('conjure-celestial'), 8)
    const heal = summonView(c, 17, c.summons![0]!)!.actions[0]!
    expect(heal.roll).toBe(`5d12 ${mod(c) >= 0 ? '+' : '-'} ${Math.abs(mod(c))}`)
  })

  it('swings Spiritual Weapon upcast as a Bonus Action', () => {
    const s = hero('cleric', undefined, 7)
    summonFromSpell(s, 7, spell('spiritual-weapon'), 4)
    const m = s.summons![0]!
    const v = summonView(s, 7, m)!
    expect(v.command).toBe('bonus')
    expect(v.attacks[0]!.damage).toBe(`3d8 + ${mod(s)} Force`)
    beginEncounter(s)
    startTurn(s, 7)
    summonAttack(s, 7, m.id, v.attacks[0]!.key, { rng: rolls(15) })
    expect(s.turn!.bonus).toBe(false)
    expect(summonAttack(s, 7, m.id, v.attacks[0]!.key).line).toMatch(/Acted this turn/)
    expect(endEncounter(s)).toMatch(/Spiritual Weapon/)
  })

  it('raises Create Undead by the slot, falling back to Ghouls when the slot is too low', () => {
    expect([6, 7, 8, 9].map((n) => createUndeadCount('Ghoul', n))).toEqual([3, 4, 5, 6])
    expect(createUndeadCount('Mummy', 8)).toBe(0)
    const s = hero('wizard', undefined, 17)
    s.summonPicks = { 'create-undead': 'Wight' }
    expect(summonFromSpell(s, 17, spell('create-undead'), 6)).toMatch(/^Wights need a higher slot/)
    expect(s.summons!.map((m) => m.name)).toEqual(['Ghoul', 'Ghoul 2', 'Ghoul 3'])
    summonFromSpell(s, 17, spell('create-undead'), 8)
    const w = s.summons!.filter((m) => m.kind === 'Wight')
    expect(w).toHaveLength(2)
    expect(w[0]).toMatchObject({ ac: 14, hpMax: 82, combatant: true })
    const v = summonView(s, 17, w[0]!)!
    expect(v.command).toBe('bonus')
    expect(v.attacks.find((a) => a.name === 'Life Drain')).toMatchObject({ dc: 13 })
    expect(endEncounter(s)).not.toMatch(/Ghoul|Wight/)
    expect(s.summons).toHaveLength(5)
  })

  it('rolls a Multiattack for one command and reasserts control with a slot that covers them', () => {
    const s = hero('wizard', undefined, 17)
    s.summonPicks = { 'create-undead': 'Ghoul' }
    summonFromSpell(s, 17, spell('create-undead'), 6)
    const g = summonView(s, 17, s.summons![0]!)!
    expect(g.multiattacks).toEqual([
      { label: '2 × Bite', keys: [g.attacks[0]!.key, g.attacks[0]!.key] },
    ])
    expect(summonView(s, 17, s.summons![0]!)!.oncePerTurn).toBe(false)
    beginEncounter(s)
    startTurn(s, 17)
    const r = summonMultiattack(s, 17, g.summon.id, g.multiattacks[0]!.keys, { rng: rolls(15) })
    expect(r.line.match(/Ghoul: Bite: /g)).toHaveLength(2)
    expect(s.turn!.bonus).toBe(false)
    expect(summonMultiattack(s, 17, g.summon.id, g.multiattacks[0]!.keys).line).toMatch(/Acted/)
    const used = s.slotsUsed?.[5] ?? 0
    expect(reassertUndead(s, 'Ghoul')).toMatch(
      /level 6 slot\): your Ghouls obey you for another 24 hours/,
    )
    expect(s.slotsUsed![5]).toBe(used + 1)
  })
})

describe('summons in the GM’s initiative', () => {
  it('seats the combatants with their own AC and drops the gone', () => {
    const s = hero('artificer', 'battle-smith', 3)
    summonFromFeature(s, 3, summonDef('steel-defender')!)
    const unseen = makeSummon(s, 3, summonDef('unseen-servant')!)
    s.summons = [...s.summons!, unseen]
    const roster = [
      {
        character_id: 'c1',
        character_name: 'Ada',
        display_name: 'p',
        summary: { summons: s.summons },
      },
    ]
    const rows = [{ id: 'r1', kind: 'pc', character_id: 'c1', initiative: 14, summon_key: null }]
    const { add } = syncSummonRows(roster as never, rows as never)
    expect(add).toHaveLength(1)
    expect(add[0]).toMatchObject({ kind: 'summon', ac: s.summons![0]!.ac, hp: 20, initiative: 14 })
  })

  it('renames a kind of summon and copies its image', () => {
    const s = hero('ranger', 'beast-master', 3)
    summonFromFeature(s, 3, summonDef('primal-companion')!)
    setSummonLook(s, 'primal-companion', { name: 'Bramble', portrait: 'x/y.png' })
    expect(s.summons![0]).toMatchObject({ name: 'Bramble', portrait: 'x/y.png' })
  })
})

describe('play choices', () => {
  it('names features in the data', () => {
    const features = new Set(
      [
        ...data.classes.flatMap((c) => c.features),
        ...data.subclasses.flatMap((s) => s.features),
        ...data.species.flatMap((s) => s.traits),
      ].map((f) => f.name),
    )
    for (const c of DND5E_PLAY_CHOICES) expect(features.has(c.feature), c.feature).toBe(true)
    for (const c of DND5E_PLAY_CHOICES.filter((x) => x.how === 'build'))
      expect(choiceOptions(data, c.key!).length, c.feature).toBeGreaterThan(1)
  })

  it('changes Fiendish Resilience’s type after a rest', () => {
    const s = hero('warlock', 'fiend-patron', 10)
    expect(rechoose(s, 10, data, 'fiendish-resilience', 'Cold')).toBe(true)
    expect(s.defenses!.resistances).toEqual(['Cold'])
    expect(buildPick(s, 'fiendish-resilience')!.value).toEqual(['Cold'])
  })

  it('rewrites nothing when the choice stays the same', () => {
    const s = hero('warlock', 'fiend-patron', 10)
    const before = JSON.parse(JSON.stringify(s))
    rechoose(s, 10, data, 'fiendish-resilience', buildPick(s, 'fiendish-resilience')!.value[0]!)
    expect(s).toEqual(before)
  })

  it('moves Nature’s Ward and the circle spells with the land', () => {
    const s = hero('druid', 'circle-of-the-land', 10)
    rechoose(s, 10, data, 'circle-of-the-land-spells', 'Polar Land')
    expect(s.defenses!.resistances).toEqual(['Cold'])
    expect(s.spells!.some((r) => r.slug === 'fog-cloud')).toBe(true)
  })

  it('grants only the chosen Dread Allegiance', () => {
    const s = hero('rogue', 'scion-of-the-three', 3)
    rechoose(s, 3, data, 'dread-allegiance', 'Myrkul')
    expect(s.defenses!.resistances).toEqual(['Necrotic'])
    expect(s.spells!.filter((r) => r.from === 'Scion of the Three').map((r) => r.slug)).toEqual([
      'chill-touch',
    ])
  })

  it('gives the Transmuter’s Stone’s benefit, and takes it back while an ally holds it', () => {
    const s = hero('wizard', 'transmuter', 3)
    rechoose(s, 3, data, 'transmuters-stone', 'Speed')
    expect(speedNow(s, 3).value).toBe(40)
    expect(saveRow(s, 3, 'CON').prof).toBe(1)
    s.picksNow = { 'Transmuter’s Stone': ['An ally'] }
    expect(speedNow(s, 3).value).toBe(30)
    expect(saveRow(s, 3, 'CON').test.bonus).toBe(Math.floor((s.abilities.CON - 10) / 2))
    s.picksNow = {}
    rechoose(s, 3, data, 'transmuters-stone', 'Resistance', 'Fire')
    expect(defensesNow(s, 3).resist).toEqual(['Fire'])
    s.picksNow = { 'Transmuter’s Stone': ['An ally'] }
    expect(defensesNow(s, 3).resist).toEqual([])
  })

  it('applies the Heavenly Spirit brew until the next rest', () => {
    const s = hero('monk', 'warrior-of-mystic-brews', 6)
    expect(defensesNow(s, 6).resist).toEqual([])
    s.picksNow = { 'Mystic Brew': ['Heavenly Spirit'] }
    expect(defensesNow(s, 6).resist).toEqual(['Cold', 'Necrotic'])
    shortRest(s, 6)
    expect(defensesNow(s, 6).resist).toEqual([])
  })

  it('lends a skill with Whispers of the Dead, and Elemental Epitome’s element while attuned', () => {
    const s = hero('rogue', 'phantom', 9)
    const skill = ['Arcana', 'History', 'Nature', 'Religion'].find(
      (k) => !s.proficiencies!.skills.includes(k),
    )!
    const before = skillRow(s, 9, skill).test.bonus
    s.picksNow = { 'Whispers of the Dead': [skill] }
    expect(skillRow(s, 9, skill).test.bonus).toBe(before + 4)
    const m = hero('monk', 'warrior-of-the-elements', 17)
    m.picksNow = { 'Elemental Epitome': ['Thunder'] }
    expect(defensesNow(m, 17).resist).not.toContain('Thunder')
    addEffect(m, 'elemental-attunement')
    expect(defensesNow(m, 17).resist).toContain('Thunder')
  })
})

describe('multiclass companions', () => {
  it('counts the Artificer’s own level, not the hero’s', () => {
    const s = hero('artificer', 'battle-smith', 3)
    s.classes = [
      {
        slug: 'artificer',
        name: 'Artificer',
        level: 3,
        hitDie: 8,
        subclassSlug: 'battle-smith',
        subclass: 'Battle Smith',
      },
      { slug: 'fighter', name: 'Fighter', level: 4, hitDie: 10 },
    ]
    summonFromFeature(s, 7, summonDef('steel-defender')!)
    expect(s.summons![0]!.hpMax).toBe(5 + 5 * 3)
  })
})
