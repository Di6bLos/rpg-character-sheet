import { describe, expect, it } from 'vitest'
import { classBySlug } from '~/data/nimble/classes'
import type { NimbleSheet } from '~/types/sheets'
import { nimbleAllyCode, parseAllyEffect, receiveNimbleAlly } from '~/utils/allyEffects'
import { recordDice, replayDice, rollDie, rollNimble } from '~/utils/dice'
import {
  allyChips,
  allyRerolls,
  dropAllyEffect,
  rerollPick,
  spendAllyEffect,
} from '~/utils/nimbleAllyEffects'
import { heroArmor, statusStats } from '~/utils/nimbleConditions'
import {
  armorNow,
  beginEncounter,
  endEncounter,
  heal,
  initiativeRoll,
  newRound,
  safeRest,
  skillCheck,
  startTurn,
  takeDamage,
} from '~/utils/nimblePlay'
import { nimbleSpeed } from '~/utils/nimbleTracked'
import { upgradesFor } from '~/utils/nimbleUpgrades'
import { build } from '~/utils/nimbleAutoBuild'
import { faces } from './classRules/kit'

function give(sheet: NimbleSheet, name: string, value?: number, from = 'Lark') {
  const code = nimbleAllyCode(name, value)
  return receiveNimbleAlly(sheet, parseAllyEffect(code)!, from)
}

const fresh = () => build(classBySlug('berserker')!)

describe('Nimble ally effects: given, applied, spent or expired', () => {
  it('codes fit hero_effects ("ally:nimble:<name>#<value>") and round-trip', () => {
    expect(nimbleAllyCode('Shield Wall', 4)).toBe('ally:nimble:Shield Wall#4')
    expect(parseAllyEffect('ally:nimble:Inspiration (advantage)#3')).toEqual({
      system: 'nimble',
      name: 'Inspiration (advantage)',
      value: 3,
    })
    expect(nimbleAllyCode('Hold the Line', 300)).toBe('ally:nimble:Hold the Line#99')
  })

  it('Shield Wall: +the shield’s armor in Armor, Defend and the GM’s view, until the encounter ends', () => {
    const s = fresh()
    const base = armorNow(s, 5).value
    s.inEncounter = true
    expect(give(s, 'Shield Wall', 4, 'Bram').line).toContain('+4 armor')
    expect(armorNow(s, 5)).toMatchObject({ value: base + 4 })
    expect(armorNow(s, 5).notes).toContain('Shield Wall from Bram +4')
    expect(heroArmor(s.ac, s.conditions, 5, s.allyEffects)).toBe(s.ac + 4)
    give(s, 'Shield Wall', 2, 'Thorne')
    expect(statusStats(s).armor).toBe(4)
    dropAllyEffect(s, s.allyEffects!.find((e) => e.from === 'Bram')!)
    expect(statusStats(s).armor).toBe(2)
    expect(endEncounter(s, 5)).toContain('Shield Wall (Thorne)')
    expect(armorNow(s, 5).value).toBe(base)
  })

  it('Courage!: a drop to 0 HP leaves the hero at 1 HP, once, then it is gone', () => {
    const s = fresh()
    give(s, 'Courage', undefined, 'Wren')
    const line = takeDamage(s, s.hp + 10, 5)
    expect(line).toContain('Courage! (Wren)')
    expect([s.hp, s.dying, s.allyEffects]).toEqual([1, false, []])
    takeDamage(s, 5, 5)
    expect(s.hp).toBe(0)
  })

  it('Move it! Move it!: advantage on Initiative and +3 speed until New round', () => {
    const s = fresh()
    const speed = nimbleSpeed(s)
    beginEncounter(s)
    give(s, 'Move it', 3, 'Bram')
    expect(nimbleSpeed(s)).toBe(speed + 3)
    const r = initiativeRoll(s, 5, faces(20, 4, 15))
    expect(r.total - s.initMod).toBe(15)
    expect(newRound(s, 5)).toContain('Move it! Move it! (Bram)')
    expect(nimbleSpeed(s)).toBe(speed)
  })

  it('an action for the next turn waits for Start turn; an action now is gained at once', () => {
    const s = fresh()
    beginEncounter(s)
    s.awaitingInitiative = false
    give(s, 'Action next turn', 1, 'Bram')
    expect(startTurn(s, 5)).toContain('+1 action from Bram')
    expect(s.actionsSpent).toBe(-1)
    expect(s.allyEffects).toEqual([])
    give(s, 'Action', 1, 'Lark')
    expect(s.actionsSpent).toBe(-2)
  })

  it('temp HP keep the higher; Hold the Line! sets a downed hero’s HP', () => {
    const s = fresh()
    s.tempHp = 5
    give(s, 'Temp HP', 3)
    expect(s.tempHp).toBe(5)
    give(s, 'Temp HP', 7)
    expect(s.tempHp).toBe(7)
    expect(give(s, 'Hold the Line', 15).line).toContain('nothing changes')
    s.hp = 0
    s.dying = true
    give(s, 'Hold the Line', 15, 'Bram')
    expect([s.hp, s.dying]).toEqual([15, false])
  })

  it('Coordinated Strike!: a free attack, with its odds', () => {
    const s = fresh()
    expect(give(s, 'Coordinated Strike (advantage)').freeAttack).toEqual({
      advantage: true,
      clean: true,
    })
    expect(give(s, 'Coordinated Strike').freeAttack).toEqual({ advantage: false, clean: false })
  })

  it('Inspiration, Optimistic and Shining Mandate wait until used; a Safe Rest ends them', () => {
    const s = fresh()
    give(s, 'Inspiration (advantage)', 3)
    give(s, 'Optimistic', undefined, 'Pip')
    give(s, 'Shining Mandate', 8, 'Wren')
    expect(allyChips(s).map((c) => c.label)).toEqual([
      'Inspiration',
      'Optimistic',
      'Shining Mandate d8',
    ])
    expect(allyRerolls(s, 'attack').map((e) => e.from)).toEqual(['Lark', 'Pip'])
    expect(allyRerolls(s, 'skill').map((e) => e.from)).toEqual(['Pip'])
    expect(spendAllyEffect(s, 'inspiration')).toMatchObject({ adv: true, value: 3 })
    safeRest(s, 5)
    expect(s.allyEffects).toEqual([])
  })

  it('attack cards and Defend list what an ally gave under Upgraded by, with the giver', () => {
    const s = fresh()
    give(s, 'Shining Mandate', 8, 'Wren')
    give(s, 'Inspiration', 2)
    give(s, 'Shield Wall', 4, 'Bram')
    const weapon = upgradesFor(s, { target: s.attacks[0]!.name, weapon: '' }).map((u) => u.name)
    expect(weapon).toEqual(
      expect.arrayContaining([
        'Shining Mandate from Wren (+d8)',
        'Songweaver’s Inspiration from Lark (reroll a die, +2 damage)',
      ]),
    )
    expect(upgradesFor(s, { target: 'Defend' }).map((u) => u.name)).toContain(
      'Shield Wall from Bram (+4 armor)',
    )
  })

  it('statuses an ally gave show with who gave them while the condition is on', () => {
    const s = fresh()
    give(s, 'Warded', undefined, 'Sable')
    expect(allyChips(s)).toMatchObject([{ label: 'Warded', from: 'Sable' }])
    s.conditions = []
    expect(allyChips(s)).toEqual([])
  })

  it('Optimistic can be given again once the gnome is healed to max HP', () => {
    const s = fresh()
    s.uses['Optimistic~used'] = { used: 1 }
    s.hp = 1
    heal(s, 1)
    expect(s.uses['Optimistic~used']?.used).toBe(1)
    heal(s, 999)
    expect(s.uses['Optimistic~used']?.used).toBe(0)
  })
})

describe('the reroll: one die again, the rest as before', () => {
  it('picks the Primary Die when it missed, else the lowest kept die', () => {
    expect(rerollPick([1, 6, 2], [], 0)).toBe(0)
    expect(rerollPick([5, 6, 2], [], 0)).toBe(2)
    expect(rerollPick([5, 1, 3], [1], 0)).toBe(2)
  })

  it('replays an attack with the rerolled die and keeps the explosions and riders', () => {
    const expr = { count: 2, sides: 6, mod: 2 }
    let first: ReturnType<typeof rollNimble> | null = null
    let rider = 0
    const record = recordDice(() => {
      first = rollNimble(expr, null, faces(6, 1, 4))
      rider = rollDie(4, faces(4, 3))
    })
    expect(first!.miss).toBe(true)
    expect(record.main).toEqual([1, 4])
    expect(record.rest).toEqual([{ sides: 4, value: 3 }])
    let again: ReturnType<typeof rollNimble> | null = null
    replayDice({ ...record, main: [5, 4] }, () => {
      again = rollNimble(expr, null, faces(6, 2))
      rider = rollDie(4, faces(4, 1))
    })
    expect(again!).toMatchObject({ miss: false, total: 11, dice: [5, 4] })
    expect(rider).toBe(3)
  })

  it('a d20 check records its kept die', () => {
    const s = fresh()
    const record = recordDice(() => {
      skillCheck(s, s.skills[0]!.name, { odds: -1 }, faces(20, 3, 12))
    })
    expect([record.main, record.dropped]).toEqual([[3, 12], [0]])
    expect(rerollPick(record.main!, record.dropped, record.primary)).toBe(1)
  })
})
