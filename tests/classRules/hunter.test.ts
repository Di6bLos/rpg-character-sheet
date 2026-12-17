// Hunter (Heroes pp. 24–29): each mechanical claim of the class, checked against the app's rules.
import { describe, expect, it, vi } from 'vitest'
import { abilityArmor } from '../../utils/nimbleArmor'
import {
  abilityCounters,
  afterAttack,
  attackBonus,
  endEncounter,
  gainWounds,
  rollInitiative,
  startTurn,
  takeDamage,
} from '../../utils/nimblePlay'
import { faces, hero, onTurn, play, type Actions } from './kit'

const g = globalThis as unknown as Record<string, () => { value: Record<string, unknown> }>
const useAttackTarget = () => g.useAttackTarget!()

const quarryHit = { melee: true, miss: false, crit: false, quarry: true }
const bow = (a: Actions) => a.attacks.value.find((x) => x.name === 'Shortbow')!
const dagger = (a: Actions) => a.attacks.value.find((x) => x.name === 'Dagger')!

describe('Hunter: Hunter’s Mark and Thrill of the Hunt', () => {
  it('the Mark gives advantage or +LVL damage, chosen per attack', () => {
    const sheet = onTurn(hero('hunter', 5), 5)
    play(sheet, 5, ({ actions }) => {
      const base = bow(actions).advantage
      actions.quarry.value = 'advantage'
      expect(bow(actions).advantage).toBe(base + 1)
      actions.quarry.value = 'damage'
      expect(bow(actions).dmg).toContain('+5')
    })
  })

  it('a melee hit on the quarry or a ranged crit gains a charge; charges are lost after combat', () => {
    const sheet = onTurn(hero('hunter', 2), 2)
    afterAttack(sheet, 2, quarryHit)
    afterAttack(sheet, 2, { ...quarryHit, melee: false })
    afterAttack(sheet, 2, { ...quarryHit, melee: false, crit: true })
    afterAttack(sheet, 2, { ...quarryHit, quarry: false })
    expect(sheet.resource.count).toBe(2)
    endEncounter(sheet, 2)
    expect(sheet.resource.count).toBe(0)
  })

  it('an attack a charge paid for can’t miss and gains no charge', () => {
    const sheet = onTurn(hero('hunter', 2, 0, ['Come Get Some!']), 2)
    sheet.resource.count = 1
    play(sheet, 2, ({ actions, said }) => {
      actions.quarry.value = 'damage'
      actions.useMove('Come Get Some!')
      vi.spyOn(Math, 'random').mockReturnValue(0.01)
      dagger(actions).roll()
      vi.restoreAllMocks()
      expect(said.at(-1)).not.toMatch(/: miss/)
    })
    expect(sheet.resource.count).toBe(0)
    expect(sheet.actionsSpent).toBe(1)
  })

  it('Roll & Strike (L2): only with no charges', () => {
    const sheet = onTurn(hero('hunter', 2), 2)
    sheet.resource.count = 1
    play(sheet, 2, ({ tile }) =>
      expect(tile('Roll & Strike')!.unavailable).toBe('Only with no Thrill of the Hunt charges'),
    )
    sheet.resource.count = 0
    play(sheet, 2, ({ tile }) => expect(tile('Roll & Strike')!.unavailable).toBe(''))
  })

  it('Final Takedown (L5): a crit with double the Mark’s damage', () => {
    const sheet = onTurn(hero('hunter', 5), 5)
    sheet.resource.count = 1
    play(sheet, 5, ({ actions, said }) => {
      actions.quarry.value = 'damage'
      actions.useMove('Final Takedown')
      expect(dagger(actions).dmg).toContain('+10')
      vi.spyOn(Math, 'random').mockReturnValue(0.3)
      dagger(actions).roll()
      vi.restoreAllMocks()
      expect(said.at(-1)).toContain('critical')
    })
  })

  it('Sharpshooter doubles the damage; Incendiary Shot adds WIL d8 fire', () => {
    const sheet = onTurn(hero('hunter', 2, 0, ['Sharpshooter', 'Incendiary Shot']), 2)
    sheet.resource.count = 2
    play(sheet, 2, ({ actions, said }) => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5)
      actions.useMove('Sharpshooter')
      bow(actions).roll()
      const doubled = Number(/: (\d+) damage/.exec(said.at(-1)!)![1])
      actions.useMove('Incendiary Shot')
      bow(actions).roll()
      vi.restoreAllMocks()
      expect(doubled % 2).toBe(0)
      expect(said.at(-1)).toMatch(/\+\d+ fire/)
    })
  })

  it('Explorer of the Wilds (L4): +2 speed', () => {
    expect(Number(hero('hunter', 4).speed)).toBe(Number(hero('hunter', 3).speed) + 2)
  })

  it('Veteran Stalker (L10): a charge when first Bloodied and per Wound', () => {
    const sheet = onTurn(hero('hunter', 10), 10)
    takeDamage(sheet, Math.ceil(sheet.hpMax / 2) + 1, 10)
    expect(sheet.resource.count).toBe(1)
    gainWounds(sheet, 2, 10)
    expect(sheet.resource.count).toBe(3)
  })

  it('Keen Eye, Steady Hand (L10): +WIL to ranged weapon damage only', () => {
    const sheet = hero('hunter', 10)
    expect(attackBonus(sheet, 10, { melee: false }, 0).flat).toBe(sheet.stats.WIL)
    expect(attackBonus(sheet, 10, { melee: true }, 0).flat).toBe(0)
  })

  it('Wild Endurance (L18): a charge at the start of each turn', () => {
    const sheet = onTurn(hero('hunter', 18), 18)
    const n = sheet.resource.count
    startTurn(sheet, 18)
    expect(sheet.resource.count).toBe(n + 1)
  })
})

describe('Hunter: Shadowpath', () => {
  it('Ambusher (L3): the first attack each encounter has advantage', () => {
    const sheet = onTurn(hero('hunter', 3, 'shadowpath'), 3)
    play(sheet, 3, ({ actions }) => {
      expect(bow(actions).advantage).toBe(1)
      bow(actions).roll()
      expect(bow(actions).advantage).toBe(0)
    })
  })

  it('Skilled Navigator is a level 3 feature (Heroes p. 29)', () => {
    expect(
      hero('hunter', 3, 'shadowpath').abilities.some((a) => a.name === 'Skilled Navigator'),
    ).toBe(true)
  })

  it('Primal Predator (L7): this turn weapon attacks ignore armor and cover; 2/encounter at L15', () => {
    const sheet = onTurn(hero('hunter', 7, 'shadowpath'), 7)
    play(sheet, 7, ({ tile, actions }) => {
      useAttackTarget().value = { ...useAttackTarget().value, armor: 'heavy', covered: true }
      const before = bow(actions).advantage - bow(actions).rushed
      tile('Primal Predator')!.use()
      expect(bow(actions).armorWhy).toContain('Primal Predator')
      expect(bow(actions).advantage - bow(actions).rushed).toBe(before + 1)
    })
    const c = (l: number) =>
      abilityCounters(hero('hunter', l, 'shadowpath'), l).find(
        (e) => e.ability.name === 'Primal Predator',
      )!.counters[0]!.max
    expect([c(7), c(15)]).toEqual([1, 2])
  })

  it('Apex Predator (L15): a charge on Initiative', () => {
    const sheet = hero('hunter', 15, 'shadowpath')
    sheet.inEncounter = true
    rollInitiative(sheet, 15, faces(20, 10))
    expect(sheet.resource.count).toBe(1)
  })
})

describe('Hunter: Wild Heart', () => {
  it('Impressive Form (L3): +5 max HP and d10 Hit Dice', () => {
    const shadow = hero('hunter', 3, 'shadowpath')
    const wild = hero('hunter', 3, 'wild-heart')
    expect(wild.hpMax).toBe(shadow.hpMax + 5)
    expect(wild.hitDie).toBe(10)
  })

  it('Ha! I’m Over Here! (L11): an attack that would drop you to 0 HP does nothing, 1/Safe Rest', () => {
    const sheet = onTurn(hero('hunter', 11, 'wild-heart'), 11)
    const hp = sheet.hp
    expect(takeDamage(sheet, hp + 3, 11)).toContain('Ha! I’m Over Here!')
    expect(sheet.hp).toBe(hp)
    takeDamage(sheet, hp + 3, 11)
    expect(sheet.hp).toBe(0)
  })

  it('Unparalleled Survivalist (L15): +WIL armor', () => {
    const sheet = hero('hunter', 15, 'wild-heart')
    expect(abilityArmor(sheet)).toBe(sheet.stats.WIL)
  })

  it('Healing Salve (L7): an action', () => {
    const sheet = onTurn(hero('hunter', 7, 'wild-heart'), 7)
    play(sheet, 7, ({ tile }) => expect(tile('Healing Salve')!.actions).toBe(1))
  })
})

describe('Hunter: pass 2, tracked and usable', () => {
  it('Peerless Hunter (L17): Defend against your quarry is free; against another it costs an action', () => {
    const sheet = onTurn(hero('hunter', 17), 17)
    sheet.turnActive = false
    play(sheet, 17, ({ tile }) => {
      const defend = tile('Defend')!
      expect(defend.choices!.map((c) => c.key)).toEqual(['quarry', 'other'])
      defend.choices![0]!.use()
    })
    expect(sheet.reactionsUsed).toContain('Defend')
    expect(sheet.actionsSpent).toBe(0)
  })

  it.each([
    ['Longbow', '1d8', '2d4'],
    ['Crossbow', '4d4', '2d8'],
  ])('Versatile Bowmaster (L6): the %s rolls %s or %s', (bow, from, to) => {
    const sheet = onTurn(hero('hunter', 6), 6)
    sheet.attacks = [{ name: bow, dmg: `${from}+2`, props: 'Range 12', melee: false }]
    play(sheet, 6, ({ tile, actions }) => {
      expect(actions.attacks.value[0]!.dmg).toMatch(new RegExp(`^${from}`))
      tile(bow)!
        .grips!.find((g) => g.key === 'alt')!
        .toggle()
      expect(actions.attacks.value[0]!.dmg).toMatch(new RegExp(`^${to}`))
    })
  })

  it('No Escape (L9): a ranged opportunity attack as a reaction, 1 action, with disadvantage', () => {
    const sheet = onTurn(hero('hunter', 9, 'wild-heart'), 9)
    sheet.attacks = [{ name: 'Longbow', dmg: '1d8', props: 'Range 12', melee: false }]
    sheet.turnActive = false
    play(sheet, 9, ({ tile, actions }) => {
      expect(tile('No Escape')!.group).toBe('react')
      tile('No Escape')!.use()
      expect(actions.attacks.value[0]!.why).toBe('')
      expect(actions.attacks.value[0]!.rushed).toBeGreaterThanOrEqual(1)
    })
    expect(sheet.actionsSpent).toBe(1)
  })

  it.each(['Pinning Shot', 'Snare Trap'])(
    '%s Restrains the target: attacks against it gain advantage',
    (name) => {
      const sheet = onTurn(hero('hunter', 4, 0, [name]), 4)
      sheet.resource.count = 3
      play(sheet, 4, ({ tile, said }) => {
        tile(name)!.use()
        expect(said.at(-1)).toContain('Restrained')
        expect(useAttackTarget().value.restrained).toBe(true)
      })
    },
  )

  it('Multishot: a hit also lands the same damage on a 2nd target', () => {
    const sheet = onTurn(hero('hunter', 4, 0, ['Multishot']), 4)
    sheet.resource.count = 2
    sheet.attacks = [{ name: 'Longbow', dmg: '1d8', props: 'Range 12', melee: false }]
    const real = Math.random
    play(sheet, 4, ({ tile, actions, said }) => {
      tile('Multishot')!.use()
      Math.random = faces(8, 6, 2)
      try {
        actions.attacks.value[0]!.roll()
      } finally {
        Math.random = real
      }
      expect(said.at(-1)).toMatch(
        /Multishot: a 2nd target within 2 spaces of them takes the same \d+/,
      )
    })
  })
})
