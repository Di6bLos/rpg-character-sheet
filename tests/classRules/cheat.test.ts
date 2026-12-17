// The Cheat (Heroes pp. 12–17): each mechanical claim of the class, checked against the app's rules.
import { describe, expect, it, vi } from 'vitest'
import { abilityArmor } from '../../utils/nimbleArmor'
import { sheetResource } from '../../utils/nimbleBuild'
import { rollNimble } from '../../utils/dice'
import {
  abilityCounters,
  afterAttack,
  endTurn,
  newRound,
  resourceOnAttack,
  rollInitiative,
  startTurn,
  takeDamage,
} from '../../utils/nimblePlay'
import { faces, hero, onTurn, play } from './kit'

const g = globalThis as unknown as Record<string, () => { value: Record<string, unknown> }>
const useAttackTarget = () => g.useAttackTarget!()

const hit = (crit: boolean) => ({ miss: false, crit, total: 5, bonus: 0, dice: [4] })
const dagger = { name: 'Dagger', melee: true, props: '' }

describe('Cheat: Sneak Attack', () => {
  it.each([
    [1, 1, 6],
    [3, 1, 8],
    [7, 2, 8],
    [9, 2, 10],
    [11, 2, 12],
    [15, 2, 20],
    [17, 3, 20],
  ])('level %i: %id%i on a crit, once a turn', (level, roll, die) => {
    const sheet = onTurn(hero('cheat', level), level)
    const r = sheetResource(sheet, level)!
    expect([r.roll, r.die]).toEqual([roll, die])
    expect(resourceOnAttack(sheet, level, dagger, hit(false), 0).extra).toBe(0)
    const first = resourceOnAttack(sheet, level, dagger, hit(true), 0)
    expect(first.extra).toBeGreaterThanOrEqual(roll)
    expect(resourceOnAttack(sheet, level, dagger, hit(true), 0).extra).toBe(0)
    endTurn(sheet, level)
    expect(resourceOnAttack(sheet, level, dagger, hit(true), 0).extra).toBeGreaterThan(0)
  })

  it('Twist the Blade (L5) is an action, so a crit says what it would add', () => {
    const sheet = onTurn(hero('cheat', 5), 5)
    expect(resourceOnAttack(sheet, 5, dagger, hit(true), 0, faces(8, 3)).note).toContain(
      'Twist the Blade (1 action): you may set the 3 to 8 for +5',
    )
  })

  it('Twist the Blade (L13) is free once a turn: the lowest Sneak Attack die becomes its max', () => {
    const sheet = onTurn(hero('cheat', 13), 13)
    const out = resourceOnAttack(sheet, 13, dagger, hit(true), 0, faces(12, 3, 7))
    expect(out.extra).toBe(19)
    endTurn(sheet, 13)
    startTurn(sheet, 13)
    expect(resourceOnAttack(sheet, 13, dagger, hit(true), 0, faces(12, 3, 7)).extra).toBe(19)
  })
})

describe('Cheat: Vicious Opportunist', () => {
  it('a melee hit on a Distracted target sets the Primary Die to its max, once a turn', () => {
    const sheet = onTurn(hero('cheat', 1), 1)
    play(sheet, 1, ({ actions }) => {
      useAttackTarget().value.distracted = true
      vi.spyOn(Math, 'random').mockReturnValue(0.3)
      actions.attacks.value.find((a) => a.name === 'Dagger')!.roll()
      vi.restoreAllMocks()
    })
    const used = abilityCounters(sheet, 1).find((e) => e.ability.name === 'Vicious Opportunist')!
    expect(used.counters[0]!.used).toBe(1)
    expect(sheet.resource.count).toBe(1)
  })

  it('the Primary Die rule: a hit becomes a crit, a miss stays a miss', () => {
    const d = { count: 1, sides: 4, mod: 0 }
    expect(rollNimble(d, null, faces(4, 2, 1), 0, { primaryMax: true }).crit).toBe(true)
    expect(rollNimble(d, null, faces(4, 1), 0, { primaryMax: true }).miss).toBe(true)
  })

  it('Supreme Execution (L20): blades need no Distracted target', () => {
    const sheet = onTurn(hero('cheat', 20), 20)
    play(sheet, 20, ({ actions }) => {
      vi.spyOn(Math, 'random').mockReturnValue(0.3)
      const said = actions.attacks.value.find((a) => a.name === 'Dagger')
      said!.roll()
      vi.restoreAllMocks()
    })
    expect(sheet.resource.count).toBe(1)
  })
})

describe('Cheat: class abilities', () => {
  it('Cheat (L2): an Initiative under 10 becomes 10', () => {
    const sheet = hero('cheat', 2)
    sheet.inEncounter = true
    rollInitiative(sheet, 2, faces(20, 1))
    expect(sheet.initiative).toBe(10)
  })

  it('Cheat (L2): 1/round free Move or Hide and 1/day skill check to 10+INT', () => {
    const sheet = hero('cheat', 2)
    const c = abilityCounters(sheet, 2).find((e) => e.ability.name === 'Cheat')!.counters
    expect(c.map((x) => [x.label, x.max])).toEqual([
      ['per round', 1],
      ['per day', 1],
    ])
  })

  it('Quick Read (L5): 1/encounter and 1/day', () => {
    const sheet = hero('cheat', 5)
    const c = abilityCounters(sheet, 5).find((e) => e.ability.name === 'Quick Read')!.counters
    expect(c.map((x) => x.label)).toEqual(['per encounter', 'per day'])
  })

  it('THAT’S Not What Happened! (L6): 1/Safe Rest', () => {
    const sheet = hero('cheat', 6)
    const c = abilityCounters(sheet, 6).find((e) => e.ability.name.startsWith('THAT'))!.counters
    expect(c[0]!.label).toBe('per Safe Rest')
  })
})

describe('Cheat: Underhanded Abilities', () => {
  it('Misdirection: gain INT armor', () => {
    const sheet = hero('cheat', 4, 0, ['Misdirection'])
    expect(abilityArmor(sheet)).toBe(sheet.stats.INT)
  })

  it('Feinting Attack: the 2nd miss in a round, even off your turn', () => {
    const sheet = onTurn(hero('cheat', 4, 0, ['Feinting Attack']), 4)
    const miss = { melee: true, miss: true, crit: false, quarry: false }
    expect(afterAttack(sheet, 4, miss)).toBe('')
    endTurn(sheet, 4)
    expect(afterAttack(sheet, 4, miss)).toContain('Feinting Attack')
    newRound(sheet, 4)
    expect(afterAttack(sheet, 4, miss)).toBe('')
  })

  it('Steal Tempo: the 2nd crit on a turn gains 1 action', () => {
    const sheet = onTurn(hero('cheat', 4, 0, ['Steal Tempo']), 4)
    sheet.actionsSpent = 2
    const crit = { melee: true, miss: false, crit: true, quarry: false }
    afterAttack(sheet, 4, crit)
    afterAttack(sheet, 4, crit)
    expect(sheet.actionsSpent).toBe(1)
  })

  it('How’d YOU get here?!: 2 actions that pay for the melee attack', () => {
    const sheet = onTurn(hero('cheat', 4, 0, ['How’d YOU get here?!']), 4)
    play(sheet, 4, ({ tile }) => {
      expect(tile('How’d YOU get here?!')!.actions).toBe(2)
      tile('How’d YOU get here?!')!.use()
      expect(tile('Dagger')!.unavailable).toBe('')
    })
    expect(sheet.actionsSpent).toBe(2)
  })

  it('Sunder Armor: an Action', () => {
    const sheet = onTurn(hero('cheat', 4, 0, ['Sunder Armor (Medium)']), 4)
    play(sheet, 4, ({ tile }) => expect(tile('Sunder Armor (Medium)')!.actions).toBe(1))
  })
})

describe('Cheat: Scoundrel', () => {
  it('Low Blow (L3): 2 additional actions', () => {
    const sheet = onTurn(hero('cheat', 3, 'scoundrel'), 3)
    play(sheet, 3, ({ tile }) => expect(tile('Low Blow')!.actions).toBe(2))
  })

  it('Pocket Sand (L7): 2/encounter, rides on Defend', () => {
    const sheet = hero('cheat', 7, 'scoundrel')
    const c = abilityCounters(sheet, 7).find((e) => e.ability.name === 'Pocket Sand')!.counters[0]!
    expect([c.max, c.label, c.cost?.reaction]).toEqual([2, 'per encounter', 'Defend'])
  })

  it('Heads I Win (L15): LVL temp HP; this round attacks don’t miss and crit 1 lower', () => {
    const sheet = onTurn(hero('cheat', 15, 'scoundrel'), 15)
    play(sheet, 15, ({ tile }) => tile('Heads I Win, Tails You Lose')!.use())
    expect(sheet.tempHp).toBe(15)
    play(sheet, 15, ({ actions }) => {
      vi.spyOn(Math, 'random').mockReturnValue(0.01)
      actions.attacks.value.find((a) => a.name === 'Dagger')!.roll()
      vi.restoreAllMocks()
    })
    const d = { count: 1, sides: 4, mod: 0 }
    expect(rollNimble(d, null, faces(4, 1), 0, { noMiss: true }).miss).toBe(false)
    expect(rollNimble(d, null, faces(4, 3, 1), 0, { critRange: 1 }).crit).toBe(true)
    newRound(sheet, 15)
    expect(sheet.uses['Heads I Win@round']?.used).toBe(0)
  })
})

describe('Cheat: Silent Blade', () => {
  it('Cunning Strike (L7): 2/encounter', () => {
    const sheet = hero('cheat', 7, 'silent-blade')
    const c = abilityCounters(sheet, 7).find((e) => e.ability.name === 'Cunning Strike')!
    expect(c.counters[0]!.max).toBe(2)
  })
})

describe('Cheat: Twist the Blade (2) on the board', () => {
  it('its free use is named after the ability, not “Level 13”', () => {
    const sheet = onTurn(hero('cheat', 13), 13)
    const c = abilityCounters(sheet, 13).find((e) => e.ability.name === 'Twist the Blade (2)')!
    expect(c.counters[0]!.name).toBe('')
  })
})

describe('Cheat: pass 2, tracked and usable', () => {
  it('Escape Plan (Scoundrel L11): a hit that would drop you to 0 leaves you at 1 HP, Invisible, 1/Safe Rest', () => {
    const sheet = onTurn(hero('cheat', 11, 'scoundrel'), 11)
    const wounds = sheet.wounds
    const said = takeDamage(sheet, sheet.hp + 10, 11)
    expect(said).toContain('Escape Plan')
    expect(sheet.hp).toBe(1)
    expect(sheet.wounds).toBe(wounds)
    expect(sheet.conditions).toContain('Invisible')
    takeDamage(sheet, 10, 11)
    expect(sheet.hp).toBe(0)
    expect(sheet.wounds).toBe(wounds + 1)
  })

  it('Escape Plan at 0 HP: the Wounds a hit would add are not gained', () => {
    const sheet = onTurn(hero('cheat', 11, 'scoundrel'), 11)
    sheet.hp = 0
    sheet.dying = true
    const wounds = sheet.wounds
    takeDamage(sheet, 5, 11)
    expect(sheet.wounds).toBe(wounds)
  })

  it.each([
    [10, 'it dies'],
    [500, 'isn’t under'],
  ])('KILL (Silent Blade L15): a crit on a target with %i max HP: %s', (maxHp, says) => {
    const sheet = onTurn(hero('cheat', 15, 'silent-blade'), 15)
    const note = afterAttack(sheet, 15, {
      melee: true,
      miss: false,
      crit: true,
      quarry: false,
      targetMaxHp: maxHp,
    })
    expect(note.replace("isn't", 'isn’t')).toContain(says)
  })

  it('KILL on the board: the Target row’s max HP reaches the weapon’s crit', () => {
    const sheet = onTurn(hero('cheat', 15, 'silent-blade'), 15)
    const real = Math.random
    play(sheet, 15, ({ actions, said }) => {
      useAttackTarget().value = { ...useAttackTarget().value, maxHp: 5 }
      Math.random = faces(4, 4, 1)
      try {
        actions.attacks.value[0]!.roll()
      } finally {
        Math.random = real
      }
      expect(said.at(-1)).toContain('KILL: its max HP 5 is under')
    })
  })

  it('Cunning Strike: waits for a Sneak Attack; a failed save adds the dice’s max, a save spends nothing', () => {
    const sheet = onTurn(hero('cheat', 7, 'silent-blade'), 7)
    play(sheet, 7, ({ tile }) => {
      expect(tile('Cunning Strike')!.unavailable).toBe('Land a Sneak Attack first')
      expect(tile('Cunning Strike')!.choices).toHaveLength(2)
    })
    resourceOnAttack(sheet, 7, dagger, hit(true), 0, faces(8, 2, 3))
    play(sheet, 7, ({ tile, said }) => {
      tile('Cunning Strike')!.choices![1]!.use()
      expect(said.at(-1)).toContain('no use spent')
    })
    sheet.resource.count = 0
    resourceOnAttack(sheet, 7, dagger, hit(true), 0, faces(8, 2, 3))
    play(sheet, 7, ({ tile, said }) => {
      tile('Cunning Strike')!.choices![0]!.use()
      expect(said.at(-1)).toContain('max 16: +11 damage')
    })
    const c = abilityCounters(sheet, 7).find((e) => e.ability.name === 'Cunning Strike')!
    expect(c.counters[0]!.used).toBe(1)
  })

  it('Trickshot: a thrown dagger is a ranged attack and a hit ricochets for half', () => {
    const sheet = onTurn(hero('cheat', 4, 0, ['Trickshot']), 4)
    sheet.attacks = [{ name: 'Dagger', dmg: '1d4', props: 'Light, Thrown 4', melee: true }]
    const real = Math.random
    play(sheet, 4, ({ tile, actions, said }) => {
      const grip = tile('Dagger')!.grips!.find((g) => g.key === 'throw')!
      grip.toggle()
      expect(actions.attacks.value[0]!.melee).toBe(false)
      Math.random = faces(4, 4, 1)
      try {
        actions.attacks.value[0]!.roll()
      } finally {
        Math.random = real
      }
      expect(said.at(-1)).toMatch(
        /Trickshot: it ricochets to another creature within 2 spaces for \d+/,
      )
      expect(actions.attacks.value[0]!.thrown).toBe(false)
    })
  })

  it('Exploit Weakness: the action rolls the contest; winning marks the target Exploited for Vicious Opportunist', () => {
    const sheet = onTurn(hero('cheat', 4, 0, ['Exploit Weakness']), 4)
    play(sheet, 4, ({ tile, said }) => {
      tile('Exploit Weakness')!.use()
      expect(said.at(-1)).toContain('Contested INT check')
      tile('Exploit Weakness: contest')!.choices![0]!.use()
      expect(useAttackTarget().value.exploited).toBe(true)
    })
    expect(sheet.actionsSpent).toBe(1)
  })
})
