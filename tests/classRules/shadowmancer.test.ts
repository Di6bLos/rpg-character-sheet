// Shadowmancer (Heroes pp. 42–47, Reaver pp. 78–79): each mechanical claim, checked against the app.
import { describe, expect, it } from 'vitest'
import { knownSpells, sheetResource } from '../../utils/nimbleBuild'
import { summonById } from '../../data/nimble/summons'
import { summonStats, addSummon, minionCount } from '../../utils/nimbleSummons'
import { abilityCounters, endEncounter, rollInitiative, takeDamage } from '../../utils/nimblePlay'
import { spellDamage } from '../../utils/nimbleSpellDamage'
import { spellByName } from '../../data/nimble/spells'
import { faces, hero, onTurn, play } from './kit'
import { slaySummon } from '../../utils/nimbleSummons'

const minion = summonById('shadow-minion')!

describe('Shadowmancer: Pilfered Power', () => {
  it('DEX uses; over the limit the patron deals half your max HP', () => {
    const sheet = onTurn(hero('shadowmancer', 2), 2)
    expect(sheetResource(sheet, 2)!.max).toBe(sheet.stats.DEX)
    sheet.resource.count = sheet.stats.DEX
    const hp = sheet.hp
    play(sheet, 2, ({ spells, said }) => {
      const s = spells.tiers.value.flatMap((t) => t.spells).find((x) => x.tier === 1)!
      expect(s.usesPact).toBe(true)
      spells.cast(s)
      expect(said.join(' ')).toContain(`your patron deals ${Math.floor(sheet.hpMax / 2)} damage`)
    })
    expect(sheet.hp).toBe(Math.max(0, hp - Math.floor(sheet.hpMax / 2)))
  })

  it.each([
    [2, 1],
    [5, 2],
    [7, 3],
    [10, 4],
    [13, 5],
    [16, 6],
    [19, 7],
  ])('level %i: every tiered spell is cast at tier %i', (level, tier) => {
    const sheet = onTurn(hero('shadowmancer', level), level)
    play(sheet, level, ({ spells }) => {
      const s = spells.tiers.value.flatMap((t) => t.spells).find((x) => x.tier === 1)!
      expect(s.at).toBe(tier)
    })
  })

  it('Heart of Burning Fire (Red Dragon L11): Initiative gives back a use, lost after combat', () => {
    const sheet = hero('shadowmancer', 11, 'red-dragon')
    sheet.resource.count = 2
    sheet.inEncounter = true
    rollInitiative(sheet, 11, faces(20, 10))
    expect(sheet.resource.count).toBe(1)
    endEncounter(sheet, 11)
    expect(sheet.resource.count).toBe(2)
  })
})

describe('Shadowmancer: Shadow Blast and minions', () => {
  it.each([
    [1, 1],
    [5, 2],
    [10, 3],
    [15, 4],
    [20, 5],
  ])('level %i: Shadow Blast is %id12+KEY', (level, dice) => {
    const sheet = hero('shadowmancer', level)
    const d = spellDamage(sheet, level, spellByName('Shadow Blast')!, 0)!
    expect(d.dice).toMatch(new RegExp(`^${dice}d12\\+`))
  })

  it.each([
    [1, 1],
    [5, 2],
    [10, 3],
  ])('level %i: minions attack at Reach %i, 1d12; at most INT or LVL', (level, reach) => {
    const sheet = hero('shadowmancer', level)
    const st = summonStats(sheet, level, minion)
    expect([st.reach, st.die, st.cap]).toEqual([reach, 12, Math.min(sheet.stats.INT, level)])
  })

  it('Shadow Magus: +4 Reach, d10', () => {
    const sheet = hero('shadowmancer', 4, 0, ['Shadow Magus'])
    expect(summonStats(sheet, 4, minion)).toMatchObject({ reach: 5, die: 10 })
  })

  it('Eldritch Usurper (L20): one summon brings 2', () => {
    const sheet = hero('shadowmancer', 20)
    addSummon(sheet, 20, 'shadow-minion')
    expect(minionCount(sheet)).toBe(2)
  })

  it('Armor of Shadows: damage you take is reduced by your minions', () => {
    const sheet = onTurn(hero('shadowmancer', 4, 0, ['Armor of Shadows']), 4)
    addSummon(sheet, 4, 'shadow-minion', { count: 2 })
    const hp = sheet.hp
    expect(takeDamage(sheet, 5, 4)).toContain('Armor of Shadows: 2 less')
    expect(sheet.hp).toBe(hp - 3)
  })

  it('minions abandon you when combat ends', () => {
    const sheet = onTurn(hero('shadowmancer', 4), 4)
    addSummon(sheet, 4, 'shadow-minion')
    endEncounter(sheet, 4)
    expect(minionCount(sheet)).toBe(0)
  })

  it('Shadowmastery (2) is a level 8 choice (Heroes p. 45)', () => {
    const at8 = hero('shadowmancer', 8)
    const at7 = hero('shadowmancer', 7)
    expect(at8.spells.utility.length).toBe(at7.spells.utility.length + 1)
  })
})

describe('Shadowmancer: Abyssal Depths', () => {
  it('Glacial Resilience (L11): 10×LVL temp HP and ends negative conditions, 1/Safe Rest', () => {
    const sheet = onTurn(hero('shadowmancer', 11, 'abyssal-depths'), 11)
    sheet.conditions = ['Prone', 'Poisoned', 'Invisible']
    play(sheet, 11, ({ tile }) => tile('Glacial Resilience')!.use())
    expect(sheet.tempHp).toBe(110)
    expect(sheet.conditions).toEqual(['Invisible', 'Glacial Resilience'])
    const c = abilityCounters(sheet, 11).find((e) => e.ability.name === 'Glacial Resilience')!
    expect(c.counters[0]!.used).toBe(1)
  })

  it('Shadowfrost (L7) and Cryomancer’s Reprisal (L15) are alternate costs', () => {
    const sheet = onTurn(hero('shadowmancer', 15, 'abyssal-depths'), 15)
    sheet.tempHp = 10
    play(sheet, 15, ({ spells }) => {
      const ice = spells.tiers.value.flatMap((t) => t.spells).filter((s) => s.school === 'ice')
      const labels = ice.flatMap((s) => s.alts.map((a) => a.label)).join(' ')
      expect(labels).toContain('(Cryomancer’s Reprisal)')
    })
  })
})

describe('Shadowmancer: Reaver', () => {
  it('Hollow One: no Shadow Blast; Bonescythe instead', () => {
    const sheet = hero('shadowmancer', 3, 'reaver')
    const spells = knownSpells(sheet).map((s) => s.name)
    expect(spells).not.toContain('Shadow Blast')
    expect(spells).toContain('Bonescythe')
  })

  it('Shadow Exploit (L3): tiered spells cost minions, 1 more per spell this encounter', () => {
    const sheet = onTurn(hero('shadowmancer', 3, 'reaver'), 3)
    addSummon(sheet, 3, 'shadow-minion', { count: 3, ignoreCap: true })
    play(sheet, 3, ({ spells }) => {
      const s = () => spells.tiers.value.flatMap((t) => t.spells).find((x) => x.tier === 1)!
      expect(s().cost).toBe('1 minion')
      spells.cast(s())
      expect(s().cost).toBe('2 minions')
    })
    expect(minionCount(sheet)).toBe(2)
  })

  it('I’m the Patron Now! (L15): 2 free minions on Initiative', () => {
    const sheet = hero('shadowmancer', 15, 'reaver')
    sheet.inEncounter = true
    rollInitiative(sheet, 15, faces(20, 10))
    expect(minionCount(sheet)).toBe(2)
  })
})

describe('Shadowmancer: pass 2, tracked and usable', () => {
  it('Shadow Rush: the command tile sets how many minions deal the max, then die', () => {
    const sheet = onTurn(hero('shadowmancer', 6, 0, ['Shadow Rush']), 6)
    addSummon(sheet, 6, 'shadow-minion', { ignoreCap: true, count: 3 })
    const real = Math.random
    play(sheet, 6, ({ tile, said }) => {
      const cmd = tile('Command shadow minions')!
      expect(cmd.amount!.max).toBe(3)
      cmd.amount!.set(2)
      Math.random = faces(6, 3)
      try {
        tile('Command shadow minions')!.use()
      } finally {
        Math.random = real
      }
      expect(said.at(-1)).toContain('Shadow Rush: 2 minions dealt the max and died')
    })
    expect(sheet.summons.filter((m) => m.def === 'shadow-minion')).toHaveLength(1)
  })

  it('Vengeful Blast: a minion’s death readies Shadow Blast as a reaction, even after casting it this turn', () => {
    const sheet = onTurn(hero('shadowmancer', 6, 0, ['Vengeful Blast']), 6)
    addSummon(sheet, 6, 'shadow-minion', { ignoreCap: true, count: 2 })
    sheet.uses['Shadow Blast@turn'] = { used: 1 }
    play(sheet, 6, ({ tile }) =>
      expect(tile('Vengeful Blast')!.unavailable).toBe('When a minion dies'),
    )
    slaySummon(sheet, 6, sheet.summons[0]!.id)
    play(sheet, 6, ({ tile, said }) => {
      expect(tile('Vengeful Blast')!.group).toBe('react')
      tile('Vengeful Blast')!.use()
      expect(said.at(-1)).toContain('Vengeful Blast: Shadow Blast as a reaction')
    })
    expect(sheet.reactionsUsed).toContain('Vengeful Blast')
    expect(sheet.actionsSpent).toBe(1)
  })

  it('Eldritch Usurper (L20): summons 2 minions, each taking 12 damage at once to kill', () => {
    const sheet = hero('shadowmancer', 20)
    addSummon(sheet, 20, 'shadow-minion')
    const minions = sheet.summons.filter((m) => m.def === 'shadow-minion')
    expect(minions).toHaveLength(2)
    expect(minions.every((m) => m.hpMax === 12)).toBe(true)
  })

  it('Grim Harrow (Reaver L7): a Bonescythe hit lists its dice to divide among targets', () => {
    const sheet = onTurn(hero('shadowmancer', 7, 'reaver'), 7)
    sheet.attacks.push({ name: 'Bonescythe', dmg: '2d12', props: 'Reach 2', melee: true })
    const real = Math.random
    play(sheet, 7, ({ actions, said }) => {
      Math.random = faces(12, 7, 4)
      try {
        actions.attacks.value.find((a) => a.name === 'Bonescythe')!.roll()
      } finally {
        Math.random = real
      }
      expect(said.at(-1)).toMatch(/Grim Harrow: divide the dice \(7, 4, each \+\d+ necrotic\)/)
    })
  })
})
