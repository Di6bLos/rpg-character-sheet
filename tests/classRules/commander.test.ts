// Commander (Heroes pp. 18–23): each mechanical claim of the class, checked against the app's rules.
import { describe, expect, it, vi } from 'vitest'
import { sheetResource } from '../../utils/nimbleBuild'
import { rollNimble } from '../../utils/dice'
import {
  LAST_MISS,
  abilityCounters,
  endEncounter,
  rollInitiative,
  weaponMastery,
} from '../../utils/nimblePlay'
import { fieldRest } from '../../utils/nimblePlay'
import { moveSpaces } from '../../utils/nimbleTracked'
import { faces, hero, onTurn, play } from './kit'
import { nimbleAllyCode, parseAllyEffect, receiveNimbleAlly } from '../../utils/allyEffects'
import { coordinatedGifts, moveItGift } from '../../utils/nimbleAllyEffects'
import { armorNow, beginEncounter, defendBlock, newRound, startTurn } from '../../utils/nimblePlay'
import { applyHpChange } from '../../utils/heroHpChange'
import { nimbleSpeed } from '../../utils/nimbleTracked'

const strike = (sheet: ReturnType<typeof hero>, level: number) =>
  abilityCounters(sheet, level).find((e) => e.ability.name.startsWith('Coordinated Strike!'))!

describe('Commander: Combat Dice', () => {
  it.each([
    [4, 6],
    [5, 8],
    [9, 10],
    [13, 12],
    [17, 20],
  ])('level %i: STR Combat Dice of d%i on Initiative, lost when combat ends', (level, die) => {
    const sheet = hero('commander', level)
    const r = sheetResource(sheet, level)!
    expect(r.die).toBe(die)
    sheet.inEncounter = true
    rollInitiative(sheet, level, faces(20, 12))
    expect(sheet.resource.count).toBe(r.max)
    expect(r.max).toBeGreaterThanOrEqual(sheet.stats.STR)
    endEncounter(sheet, level)
    expect(sheet.resource.count).toBe(0)
  })

  it('Survey the Battlefield (Vanguard L11): +1 max Combat Dice', () => {
    const plain = sheetResource(hero('commander', 11, 'bulwark'), 11)!.max
    expect(sheetResource(hero('commander', 11, 'vanguard'), 11)!.max).toBe(plain + 1)
  })

  it('Heavy Strike adds its Combat Die to the next attack’s damage', () => {
    const sheet = onTurn(hero('commander', 4, 0, ['Heavy Strike']), 4)
    sheet.resource.count = 2
    play(sheet, 4, ({ actions }) => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5)
      actions.useMove('Heavy Strike')
      const axe = actions.attacks.value.find((a) => a.name === 'Hand Axe')!
      expect(axe.dmg).toMatch(/\+4\b/)
      vi.restoreAllMocks()
    })
  })

  it('Inerrant Strike rerolls the missed attack for free with +1 Primary Die and its die', () => {
    const sheet = onTurn(hero('commander', 4), 4)
    sheet.abilities.push({
      name: 'Inerrant Strike',
      src: 'test',
      desc: 'Reroll a missed attack, add 1 to the Primary Die, and deal extra damage equal to a roll of your Combat Die.',
    })
    sheet.resource.count = 2
    sheet.actionsSpent = 3
    sheet.uses[LAST_MISS] = { used: 1 }
    play(sheet, 4, ({ actions }) => {
      actions.useMove('Inerrant Strike')
      expect(actions.prepaid.value).toBe(1)
      expect(actions.attacks.value.find((a) => a.name === 'Hand Axe')!.why).toBe('')
    })
  })

  it('Sweeping Strike: 2 actions, and that attack does not miss on a 1', () => {
    const sheet = onTurn(hero('commander', 4), 4)
    sheet.abilities.push({
      name: 'Sweeping Strike',
      src: 'test',
      desc: '2 actions: Select any contiguous area within your weapon’s Reach and damage ALL targets there. This attack does not miss on a 1.',
    })
    sheet.resource.count = 2
    play(sheet, 4, ({ actions, said }) => {
      actions.useMove('Sweeping Strike')
      expect(sheet.actionsSpent).toBe(2)
      vi.spyOn(Math, 'random').mockReturnValue(0.01)
      actions.attacks.value.find((a) => a.name === 'Hand Axe')!.roll()
      vi.restoreAllMocks()
      expect(said.at(-1)).not.toMatch(/: miss/)
    })
  })
})

describe('Commander: Coordinated Strike!', () => {
  it.each([
    ['bulwark', 1, 0],
    ['bulwark', 9, 1],
    ['bulwark', 13, 2],
    ['bulwark', 17, 3],
    ['vanguard', 7, 1],
  ])('%s level %i: INT + %i uses per Safe Rest, 1/round', (sub, level, extra) => {
    const sheet = hero('commander', level, sub)
    const c = strike(sheet, level).counters
    expect(c.find((x) => x.period === 'rest')!.max).toBe(Math.max(1, sheet.stats.INT) + extra)
    expect(c.find((x) => x.period === 'turn')!.label).toBe('per round')
  })

  it('is a free action whose attack costs no action', () => {
    const sheet = onTurn(hero('commander', 3), 3)
    sheet.actionsSpent = 3
    play(sheet, 3, ({ tile }) => {
      tile('Coordinated Strike!')!.use()
      expect(tile('Hand Axe')!.unavailable).toBe('')
    })
  })

  it('Master Commander (L5): Initiative gives back 1 spent use, lost if unspent', () => {
    const sheet = hero('commander', 5)
    const rest = () => strike(sheet, 5).counters.find((x) => x.period === 'rest')!
    sheet.uses[rest().id] = { used: rest().max }
    sheet.inEncounter = true
    rollInitiative(sheet, 5, faces(20, 12))
    expect(rest().used).toBe(rest().max - 1)
    endEncounter(sheet, 5)
    expect(rest().used).toBe(rest().max)
  })

  it('Master Commander: its attack ignores disadvantage', () => {
    const sheet = onTurn(hero('commander', 5), 5)
    sheet.rushed = 2
    sheet.conditions = ['Prone']
    play(sheet, 5, ({ tile, actions }) => {
      tile('Coordinated Strike!')!.use()
      expect(actions.attacks.value.find((a) => a.name === 'Hand Axe')!.rushed).toBe(0)
    })
  })

  it('As One! (Vanguard L15): advantage and no disadvantage; allies gain an action', () => {
    const sheet = onTurn(hero('commander', 15, 'vanguard'), 15)
    sheet.conditions = ['Prone']
    play(sheet, 15, ({ tile, actions, said }) => {
      tile('Coordinated Strike!')!.use()
      const axe = actions.attacks.value.find((a) => a.name === 'Hand Axe')!
      expect([axe.rushed, axe.advantage]).toEqual([0, 1])
      expect(said.join(' ')).toContain('As One!: your chosen allies gain 1 action')
    })
  })

  it('Juggernaut (Bulwark L7): + armor damage and +1 to the primary die', () => {
    const sheet = onTurn(hero('commander', 7, 'bulwark'), 7)
    play(sheet, 7, ({ tile, actions }) => {
      tile('Coordinated Strike!')!.use()
      expect(actions.attacks.value.find((a) => a.name === 'Hand Axe')!.dmg).toContain(
        `+${sheet.ac}`,
      )
    })
    const d = { count: 1, sides: 6, mod: 0 }
    expect(rollNimble(d, null, faces(6, 5, 2), 0, { primaryPlus: 1 })).toMatchObject({
      crit: true,
      total: 8,
    })
    expect(rollNimble(d, null, faces(6, 1), 0, { primaryPlus: 1 }).miss).toBe(true)
  })

  it.each([
    [18, 'an ally who can hear you gains 1 action'],
    [20, 'every ally within 12 spaces gains 1 action'],
  ])('level %i: the first Coordinated Strike each encounter: %s', (level, text) => {
    const sheet = onTurn(hero('commander', level), level)
    play(sheet, level, ({ tile, said }) => {
      tile('Coordinated Strike!')!.use()
      expect(said.join(' ')).toContain(text)
    })
    sheet.uses[strike(sheet, level).counters[0]!.id] = { used: 0 }
    play(sheet, level, ({ tile, said }) => {
      tile('Coordinated Strike!')!.use()
      expect(said.join(' ')).not.toContain(text)
    })
  })
})

describe('Commander: Orders and Weapon Mastery', () => {
  it('Move it! Move it!: advantage on Initiative', () => {
    const sheet = hero('commander', 2, 0, ['Move it! Move it!'])
    sheet.inEncounter = true
    expect(rollInitiative(sheet, 2, faces(20, 4, 14))).toContain('with advantage')
  })

  it('Hold the Line! and I Can Do This ALL DAY!: 1/encounter reactions', () => {
    const sheet = hero('commander', 2, 0, ['Hold the Line!', 'I Can Do This ALL DAY!'])
    for (const name of ['Hold the Line!', 'I Can Do This ALL DAY!']) {
      const c = abilityCounters(sheet, 2).find((e) => e.ability.name === name)!.counters[0]!
      expect([c.label, c.cost?.actions]).toEqual(['per encounter', 1])
    }
  })

  it.each([
    ['Hand Axe', 'Slashing Mastery', 'slashing'],
    ['Javelins', 'Piercing Mastery', 'piercing'],
    ['Mace', 'Bludgeoning Mastery', 'bludgeoning'],
  ] as const)('%s: %s', (_w, pick, key) => {
    const type = key[0]!.toUpperCase() + key.slice(1)
    const sheet = hero('commander', 6, 0, [pick])
    expect(weaponMastery(sheet, type)[key]).toBe(true)
    expect(weaponMastery(hero('commander', 5), type)[key]).toBe(false)
    expect(weaponMastery(hero('commander', 14), type)[key]).toBe(true)
  })

  it('Piercing Mastery: Javelins ignore Medium armor on the card', () => {
    const sheet = onTurn(hero('commander', 6, 0, ['Piercing Mastery']), 6)
    play(sheet, 6, ({ actions }) => {
      useAttackTarget().value.armor = 'medium'
      const j = actions.attacks.value.find((a) => a.name === 'Javelins')!
      expect(j.armorWhy).toContain('ignored: Piercing Mastery')
    })
  })

  it('Slashing Mastery: an unarmored target is never missed', () => {
    const sheet = onTurn(hero('commander', 6, 0, ['Slashing Mastery']), 6)
    play(sheet, 6, ({ actions, said }) => {
      vi.spyOn(Math, 'random').mockReturnValue(0.01)
      actions.attacks.value.find((a) => a.name === 'Hand Axe')!.roll()
      vi.restoreAllMocks()
      expect(said.at(-1)).not.toMatch(/: miss/)
    })
  })

  it('Shield Expert (Bulwark L3): Defend twice a round with a shield', () => {
    const sheet = onTurn(hero('commander', 3, 'bulwark'), 3)
    sheet.inventory.push({ name: 'Wooden Buckler', qty: '1', worn: true } as never)
    play(sheet, 3, ({ actions }) => {
      expect(actions.reactions.value.find((r) => r.name === 'Defend')!.costText).toContain('2 of 2')
    })
  })

  it('Shield Expert: each Defend reduces one hit by the Armor (Core p. 14); undo takes it back', () => {
    const sheet = onTurn(hero('commander', 3, 'bulwark'), 3)
    sheet.inventory.push({ name: 'Wooden Buckler', qty: '1', worn: true } as never)
    const armor = armorNow(sheet, 3).value
    play(sheet, 3, ({ actions, said }) => {
      actions.toggleReaction('Defend')
      expect(said.at(-1)).toContain(`The next hit you take is reduced by your Armor (${armor}).`)
      actions.toggleReaction('Defend')
    })
    sheet.hp = sheet.hpMax
    applyHpChange(sheet, 3, { id: 'a', amount: -(armor + 3), crit: false })
    expect(sheet.hp).toBe(sheet.hpMax - 3)
    play(sheet, 3, ({ actions }) => actions.toggleReaction('Defend'))
    expect(defendBlock(sheet)).toBeNull()
  })

  it('Taunting Strike (Bulwark L11): 1/turn', () => {
    const sheet = hero('commander', 11, 'bulwark')
    const c = abilityCounters(sheet, 11).find((e) => e.ability.name === 'Taunting Strike')!
    expect(c.counters[0]!.label).toBe('per turn')
  })
})

describe('Commander: Initiative reminders', () => {
  it('Move it! Move it! is reminded once', () => {
    const sheet = hero('commander', 2, 0, ['Move it! Move it!'])
    sheet.inEncounter = true
    const said = rollInitiative(sheet, 2, faces(20, 4, 14))
    expect(said.split('Move it! Move it!:').length - 1).toBe(1)
  })
})

describe('Commander: pass 2, tracked and usable', () => {
  it('Advance! (Vanguard L3): needs a move this turn, then gives the next melee attack advantage, 1/round', () => {
    const sheet = onTurn(hero('commander', 3, 'vanguard'), 3)
    play(sheet, 3, ({ tile }) =>
      expect(tile('Advance!')!.unavailable).toBe('Move toward an enemy first'),
    )
    moveSpaces(sheet, 3)
    play(sheet, 3, ({ tile, actions }) => {
      tile('Advance!')!.use()
      expect(actions.attacks.value[0]!.advantage).toBe(1)
      expect(tile('Advance!')!.unavailable).not.toBe('')
    })
  })

  it('Field Medic: a Field Rest adds the Examination bonus to the Hit Dice healed', () => {
    const sheet = hero('commander', 4, 0, ['Field Medic'])
    const exam = sheet.skills.find((k) => k.name === 'Examination')!
    const bonus = Math.max(0, Math.min(12, sheet.stats[exam.stat] + exam.points))
    sheet.hp = 1
    const said = fieldRest(sheet, { dice: 1, camp: true })
    expect(sheet.hp).toBe(
      Math.min(sheet.hpMax, 1 + Math.max(0, sheet.hitDie + sheet.stats.STR) + bonus),
    )
    if (bonus) expect(said).toContain(`Field Medic: +${bonus}`)
  })

  it('Field Medic: a healing potion rolls 1 more die; the tile spends an action and a potion', () => {
    const sheet = onTurn(hero('commander', 4, 0, ['Field Medic']), 4)
    sheet.inventory.push({ name: 'Healing Potion', qty: '2' })
    sheet.hp = 1
    play(sheet, 4, ({ tile }) => {
      expect(tile('Healing Potion')!.dice).toBe('3d4+4')
      tile('Healing Potion')!.choices![0]!.use()
    })
    expect(sheet.hp).toBeGreaterThanOrEqual(1 + 7)
    expect(sheet.inventory.find((i) => i.name === 'Healing Potion')!.qty).toBe('1')
    expect(sheet.actionsSpent).toBe(1)
  })

  it('Shield Wall (Bulwark L15): the worn shield, shared with allies', () => {
    const sheet = hero('commander', 15, 'bulwark')
    sheet.inventory.push({ name: 'Iron Shield', qty: '1', worn: true })
    play(sheet, 15, ({ tile, said }) => {
      expect(tile('Shield Wall')!.detail).toContain('Iron Shield')
      tile('Shield Wall')!.use()
      expect(said.at(-1)).toContain('Iron Shield (+4 armor)')
    })
  })

  it('Commanding Presence: the action says the WIL save DC 10+STR', () => {
    const sheet = onTurn(hero('commander', 4, 0, ['Commanding Presence']), 4)
    sheet.resource.count = 2
    play(sheet, 4, ({ tile, said }) => {
      tile('Commanding Presence')!.use()
      expect(said.at(-1)).toContain(`DC ${10 + sheet.stats.STR}`)
    })
    expect(sheet.actionsSpent).toBe(1)
  })
})

describe('Commander: pass 3, effects on allies', () => {
  const give = (sheet: ReturnType<typeof hero>, name: string, value?: number) =>
    receiveNimbleAlly(sheet, parseAllyEffect(nimbleAllyCode(name, value))!, 'Bram')

  it('Shield Wall: the ally’s Armor goes up by the shield while they are within 2 spaces', () => {
    const ally = hero('oathsworn', 3)
    const before = armorNow(ally, 3).value
    give(ally, 'Shield Wall', 4)
    expect(armorNow(ally, 3).value).toBe(before + 4)
  })

  it('Move it! Move it!: the ally rolls Initiative with advantage and has +3 speed for 1 round', () => {
    const commander = hero('commander', 3, 0, ['Move it! Move it!'])
    expect(moveItGift(commander, false)).toEqual({ name: 'Move it', value: 3, to: 'ally' })
    const ally = hero('oathsworn', 3)
    const speed = nimbleSpeed(ally)
    beginEncounter(ally)
    give(ally, 'Move it', 3)
    expect(nimbleSpeed(ally)).toBe(speed + 3)
    newRound(ally, 3)
    expect(nimbleSpeed(ally)).toBe(speed)
  })

  it('Coordinated Strike!: the ally’s free attack; As One!: +1 action on their next turn', () => {
    const vanguard = hero('commander', 15, 'vanguard')
    const gifts = coordinatedGifts(vanguard, false)
    expect(gifts.map((g) => g.name)).toContain('Action next turn')
    const ally = hero('oathsworn', 3)
    beginEncounter(ally)
    ally.awaitingInitiative = false
    for (const g of gifts) give(ally, g.name, g.value)
    startTurn(ally, 3)
    expect(ally.actionsSpent).toBe(-1)
  })

  it('Hold the Line!: a downed ally is set to 3× your LVL HP', () => {
    const ally = hero('oathsworn', 3)
    ally.hp = 0
    ally.dying = true
    give(ally, 'Hold the Line', 15)
    expect([ally.hp, ally.dying]).toEqual([15, false])
  })
})
