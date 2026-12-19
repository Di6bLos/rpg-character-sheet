// Adversarial pass: rules the earlier passes got wrong, each checked against the book's page.
import { describe, expect, it, vi } from 'vitest'
import {
  LAST_MISS,
  actionsLeft,
  canSunder,
  counterCost,
  endTurn,
  newRound,
  rage,
  rollInitiative,
  afterAttack,
  operateInvention,
  resourceOnAttack,
  spellshape,
  startTurn,
  stateNeeded,
  usableOffTurn,
} from '../../utils/nimblePlay'
import { blazingBurn, incomingHit, moveSpaces } from '../../utils/nimbleTracked'
import { applyEffect, endEffect } from '../../utils/nimbleEffects'
import { swapPoolOption } from '../../utils/nimbleBuild'
import { addSummon, commandMinions, sacrificeMinions } from '../../utils/nimbleSummons'
import type { NimbleSheet } from '../../types/sheets'
import { nimbleAllyCode, parseAllyEffect, receiveNimbleAlly } from '../../utils/allyEffects'
import { inspirationGifts } from '../../utils/nimbleAllyEffects'
import { character, withSheet } from '../helpers/board'
import type { BattleTile } from '../../composables/useBattleActions'
import { faces, hero, onTurn, play, type Spells } from './kit'

function rolling<T>(value: number, fn: () => T): T {
  vi.spyOn(Math, 'random').mockReturnValue(value)
  try {
    return fn()
  } finally {
    vi.restoreAllMocks()
  }
}

describe('Berserker (Heroes pp. 8–11)', () => {
  it('Enduring Rage (p. 8): while Dying and already Raging, you still Rage at the start of your turn, after Intensifying Fury', () => {
    const sheet = onTurn(hero('berserker', 5), 5)
    rage(sheet, 5, false, faces(4, 2, 2))
    endTurn(sheet, 5)
    sheet.hp = 0
    sheet.dying = true
    sheet.stats.STR = 6
    const said = startTurn(sheet, 5)
    expect(said).toContain('Intensifying Fury')
    expect(said).toContain('Enduring Rage')
    expect(sheet.resource.rolls).toHaveLength(2 + 1 + 2)
  })

  it('own dice (p. 8): the free Intensifying Fury die is not a Rage, so a round without attacking still ends it', () => {
    const sheet = onTurn(hero('berserker', 3), 3)
    sheet.ownDice = true
    play(sheet, 3, ({ actions }) => actions.rage([3]))
    endTurn(sheet, 3)
    newRound(sheet, 3)
    expect(startTurn(sheet, 3)).toContain('Intensifying Fury: roll a free Fury Die')
    play(sheet, 3, ({ actions }) => actions.addFury([2]))
    expect(sheet.resource.rolls).toEqual([3, 2])
    endTurn(sheet, 3)
    expect(sheet.resource.active).toBe(false)
  })

  it('own dice (p. 11): Titan’s Fury is a Rage, so it keeps the Rage going', () => {
    const sheet = onTurn(hero('berserker', 11, 'mountainheart'), 11)
    sheet.ownDice = true
    play(sheet, 11, ({ actions }) => actions.rage([3, 3]))
    endTurn(sheet, 11)
    newRound(sheet, 11)
    startTurn(sheet, 11)
    expect(rage(sheet, 11, true)).toMatch(/enter what you rolled/)
    play(sheet, 11, ({ actions }) => actions.addFury([1, 1]))
    endTurn(sheet, 11)
    expect(sheet.resource.active).toBe(true)
  })

  it('Blood Frenzy (p. 11): used for a kill from its tile, a Fury Die goes to its max', () => {
    const sheet = onTurn(hero('berserker', 3, 'red-mist'), 3)
    sheet.resource.active = true
    sheet.resource.rolls = [1, 3]
    play(sheet, 3, ({ tile, said }) => {
      tile('Blood Frenzy')!.use()
      expect(said.at(-1)).toContain('A Fury Die set to 4')
    })
    expect(sheet.resource.rolls).toEqual([4, 3])
  })
})

describe('The Cheat (Heroes pp. 14–17)', () => {
  it('THAT’S Not What Happened! (p. 15) answers an enemy’s attack, so it works on their turn', () => {
    const text =
      '(1/Safe Rest) Action: After a Distracted enemy attacks you, you may change the Primary Die roll to whatever you like.'
    expect(usableOffTurn(counterCost(text), text)).toBe(true)
    const sheet = onTurn(hero('cheat', 6), 6)
    endTurn(sheet, 6)
    play(sheet, 6, ({ tile }) => expect(tile('THAT’S Not What Happened!')!.unavailable).toBe(''))
  })

  it('Twist the Blade (p. 15) and Low Blow (p. 17) need a Sneak Attack landed this turn', () => {
    const sheet = onTurn(hero('cheat', 5, 'scoundrel'), 5)
    play(sheet, 5, ({ tile }) => {
      expect(tile('Twist the Blade')!.unavailable).toBe('Land a Sneak Attack first')
      expect(tile('Low Blow')!.unavailable).toBe('Land a Sneak Attack first')
    })
    sheet.resource.count = 1
    play(sheet, 5, ({ tile }) => {
      expect(tile('Twist the Blade')!.unavailable).toBe('')
      expect(tile('Low Blow')!.unavailable).toBe('')
    })
    expect(
      stateNeeded(
        { ...sheet, inEncounter: false, resource: { ...sheet.resource, count: 0 } },
        'When you Sneak Attack, you may spend 2 additional actions',
      ),
    ).toBe('')
  })

  it('Sunder Armor (p. 16): medium armor only, heavy with Sunder Armor (Heavy)', () => {
    const medium = hero('cheat', 4, 0, ['Sunder Armor (Medium)'])
    expect(canSunder(medium, 'medium')).toBe(true)
    expect(canSunder(medium, 'heavy')).toBe(false)
    expect(canSunder(medium, 'none')).toBe(false)
    const heavy = hero('cheat', 6, 0, ['Sunder Armor (Medium)', 'Sunder Armor (Heavy)'])
    expect(canSunder(heavy, 'heavy')).toBe(true)
  })

  it('Sunder Armor (p. 16): a sundered heavy-armored target keeps its armor without the Heavy option; the action sunders medium', () => {
    const sheet = onTurn(hero('cheat', 4, 0, ['Sunder Armor (Medium)']), 4)
    play(sheet, 4, ({ actions, tile, said }) => {
      const target = useAttackTarget()
      target.value = { ...target.value, armor: 'heavy', sundered: true }
      expect(actions.attacks.value.find((a) => a.name === 'Dagger')!.armorDmg).toContain('½')
      target.value = { ...target.value, armor: 'medium', sundered: false }
      tile('Sunder Armor (Medium)')!.use()
      expect(target.value.sundered).toBe(true)
      expect(said.at(-1)).toContain('ignore its armor')
      target.value = { ...target.value, armor: 'heavy', sundered: false }
      tile('Sunder Armor (Medium)')!.use()
      expect(target.value.sundered).toBe(false)
    })
  })

  it('“Creative” Accounting (p. 16) steals up to INT actions, not always all of them', () => {
    const sheet = onTurn(hero('cheat', 4, 0, ['“Creative” Accounting']), 4)
    sheet.stats.INT = 3
    play(sheet, 4, ({ tile }) => {
      const t = tile('“Creative” Accounting')!
      expect(t.choices!.map((c) => c.label)).toEqual([
        'Steal 1 action',
        'Steal 2 actions',
        'Steal 3 actions',
      ])
      t.choices![0]!.use()
    })
    expect(actionsLeft(sheet)).toBe(4)
    endTurn(sheet, 4)
    expect(sheet.actionsSpent).toBe(1)
  })
})

describe('Commander (Heroes pp. 20–23)', () => {
  it('Combat Tactics are 1/attack (p. 22): a 2nd die waits until the attack is rolled', () => {
    const sheet = onTurn(hero('commander', 6, 'bulwark', ['Heavy Strike', 'Lunging Strike']), 6)
    sheet.resource.count = 3
    play(sheet, 6, ({ actions, said, tile }) =>
      rolling(0.5, () => {
        actions.useMove('Heavy Strike')
        expect(tile('Lunging Strike')!.unavailable).toMatch(
          /Heavy Strike rides on your next attack/,
        )
        actions.useMove('Lunging Strike')
        expect(sheet.resource.count).toBe(2)
        expect(said.at(-1)).toMatch(/roll it first/)
        actions.attacks.value.find((a) => a.name === 'Hand Axe')!.roll()
        actions.useMove('Lunging Strike')
        expect(sheet.resource.count).toBe(1)
      }),
    )
  })

  it('Inerrant Strike (p. 22) rerolls a missed attack: it waits for a miss, once per miss', () => {
    const sheet = onTurn(hero('commander', 5, 'bulwark', ['Inerrant Strike']), 5)
    sheet.resource.count = 3
    play(sheet, 5, ({ actions, tile }) => {
      expect(tile('Inerrant Strike')!.unavailable).toBe('Miss an attack first')
      actions.useMove('Inerrant Strike')
      expect(sheet.resource.count).toBe(3)
      rolling(0.01, () => actions.attacks.value.find((a) => a.name === 'Hand Axe')!.roll())
      expect(sheet.uses[LAST_MISS]?.used).toBe(1)
      expect(tile('Inerrant Strike')!.unavailable).toBe('')
      actions.useMove('Inerrant Strike')
      expect(sheet.resource.count).toBe(2)
      expect(actions.prepaid.value).toBe(1)
      expect(tile('Inerrant Strike')!.unavailable).not.toBe('')
    })
  })
})

describe('Hunter (Heroes pp. 26–29)', () => {
  it('two Thrill of the Hunt attacks (p. 28) are two attacks: the 2nd waits for the 1st to be rolled', () => {
    const sheet = onTurn(hero('hunter', 8, 'shadowpath', ['Incendiary Shot', 'Sharpshooter']), 8)
    sheet.resource.count = 3
    play(sheet, 8, ({ actions, said }) =>
      rolling(0.5, () => {
        actions.useMove('Incendiary Shot')
        actions.useMove('Sharpshooter')
        expect(sheet.resource.count).toBe(2)
        actions.attacks.value.find((a) => a.name === 'Shortbow')!.roll()
        expect(said.at(-1)).toMatch(/Incendiary|fire/)
      }),
    )
  })

  it('Sharpshooter (p. 28) needs you not to have moved this turn', () => {
    const sheet = onTurn(hero('hunter', 8, 'shadowpath', ['Sharpshooter']), 8)
    sheet.resource.count = 2
    moveSpaces(sheet, 2)
    play(sheet, 8, ({ actions, tile }) => {
      expect(tile('Sharpshooter')!.unavailable).toBe('You moved this turn')
      actions.useMove('Sharpshooter')
    })
    expect(sheet.resource.count).toBe(2)
  })
})

describe('Mage (Heroes pp. 32–35)', () => {
  const spell = (spells: Parameters<Parameters<typeof play>[2]>[0]['spells'], name: string) =>
    spells.tiers.value.flatMap((t) => t.spells).find((x) => x.name === name)!

  it('Methodical Spellweaver (p. 34) makes the next spell 2 mana cheaper (min 1), it gives no mana back', () => {
    const sheet = onTurn(hero('mage', 4, 0, ['Methodical Spellweaver']), 4)
    sheet.mana.current = 3
    spellshape(sheet, 4, 'Methodical Spellweaver')
    expect(sheet.mana.current).toBe(3)
    play(sheet, 4, ({ spells }) => {
      expect(spell(spells, 'Shatter').mana).toBe(1)
      spells.cast(spell(spells, 'Shatter'))
      expect(sheet.mana.current).toBe(2)
      expect(spell(spells, 'Shatter').mana).toBe(2)
    })
  })

  it('Echo Casting (p. 34) costs 2× the spell’s mana for the copy, not a mana amount picked up front', () => {
    const sheet = onTurn(hero('mage', 4, 0, ['Echo Casting']), 4)
    sheet.mana.current = 10
    spellshape(sheet, 4, 'Echo Casting', 1)
    expect(sheet.mana.current).toBe(10)
    play(sheet, 4, ({ spells, said }) =>
      rolling(0.5, () => {
        spells.cast(spell(spells, 'Shatter'), false, undefined, true)
        expect(said.at(-1)).toContain('Echo Casting, 2nd target (4 mana)')
      }),
    )
    expect(sheet.mana.current).toBe(10 - 2 - 4)
  })

  it('Archmage (p. 33) is the first tiered spell each encounter, also when Force of Chaos pays for it', () => {
    const sheet = onTurn(hero('mage', 20, 'chaos'), 20)
    play(sheet, 20, ({ spells }) => {
      const s = spells.tiers.value.flatMap((t) => t.spells).find((x) => x.tier === 7)!
      expect(s.discount).toBe(true)
      spells.cast(s, false, 'chaos')
      const again = spells.tiers.value.flatMap((t) => t.spells).find((x) => x.name === s.name)!
      expect([again.discount, again.mana]).toEqual([false, 7])
    })
  })

  it('Deny Fate (p. 35): a missed spell’s Demand Control is owed even after Force of Will this round, and spends no use', () => {
    const sheet = onTurn(hero('mage', 3, 'control'), 3)
    play(sheet, 3, ({ spells, tile }) => {
      tile('Force of Will')!
        .choices!.find((c) => c.key === 'no')!
        .use()
      expect(tile('Force of Will')!.unavailable).toBe('Used this round')
      rolling(0.01, () => spells.cast(spell(spells, 'Flame Dart'), false, undefined, true))
      expect(tile('Force of Will')!.unavailable).toBe('')
      tile('Force of Will')!
        .choices!.find((c) => c.key === 'insist')!
        .use()
      expect(tile('Force of Will')!.unavailable).toBe('Used this round')
    })
  })
})

describe('Oathsworn (Heroes pp. 38–41, 75)', () => {
  const melee = (actions: Parameters<Parameters<typeof play>[2]>[0]['actions']) =>
    actions.attacks.value.find((a) => a.melee)!

  it('Zealot (p. 38): mana put all into Blessed Aim is still spent, and the aim ends with the attack', () => {
    const sheet = onTurn(hero('oathsworn', 5), 5)
    sheet.mana.current = 5
    play(sheet, 5, ({ actions }) => {
      useAttackTarget().value = { ...useAttackTarget().value, armor: 'medium' }
      actions.cycleAim()
      expect(actions.blessedAim.value).toBe(1)
      rolling(0.5, () => melee(actions).roll())
      expect(sheet.mana.current).toBe(4)
      expect(actions.blessedAim.value).toBe(0)
    })
  })

  it('Torment (p. 75) adds Lay on Hands points to damage dealt: a miss keeps them for the next hit', () => {
    const sheet = onTurn(hero('oathsworn', 7, 'oathbreaker'), 7)
    play(sheet, 7, ({ tile, actions, said }) => {
      tile('Lay on Hands')!.amount!.set(3)
      tile('Lay on Hands')!
        .choices!.find((c) => c.key === 'harm')!
        .use()
      rolling(0.01, () => melee(actions).roll())
      expect(said.at(-1)).toMatch(/miss/)
      rolling(0.6, () => melee(actions).roll())
      expect(said.at(-1)).toContain('(+3 Torment, ignoring armor)')
    })
  })

  it('Rebuke (Core p. 50) deals 2× damage to a target behind cover', () => {
    const sheet = onTurn(hero('oathsworn', 2), 2)
    play(sheet, 2, ({ spells, said }) => {
      useAttackTarget().value = { ...useAttackTarget().value, covered: true }
      const rebuke = spells.tiers.value.flatMap((t) => t.spells).find((x) => x.name === 'Rebuke')!
      rolling(0.5, () => spells.cast(rebuke, false, undefined, true))
      expect(said.at(-1)).toContain('8 radiant damage')
    })
  })

  it('Vengeance (Core p. 50) upcast rolls with advantage', () => {
    const sheet = onTurn(hero('oathsworn', 13), 13)
    play(sheet, 13, ({ spells, said }) => {
      const find = () =>
        spells.tiers.value.flatMap((t) => t.spells).find((x) => x.name === 'Vengeance')!
      spells.setUpcast(find(), 6)
      rolling(0.5, () => spells.cast(find(), false, undefined, true))
      expect(said.at(-1)).toContain('with 1× advantage')
    })
  })

  it('Explosive Judgment (p. 40) expends held Judgment Dice: with none held it waits', () => {
    const sheet = onTurn(hero('oathsworn', 3, 0, ['Explosive Judgment']), 3)
    play(sheet, 3, ({ tile }) => {
      expect(tile('Explosive Judgment')!.unavailable).toBe('No Judgment Dice held')
      tile('Explosive Judgment')!.use()
    })
    expect(actionsLeft(sheet)).toBe(3)
    sheet.resource.rolls = [5, 6]
    play(sheet, 3, ({ tile }) => expect(tile('Explosive Judgment')!.unavailable).toBe(''))
  })
})

describe('Shadowmancer (Heroes pp. 44–47)', () => {
  const spell = (spells: Parameters<Parameters<typeof play>[2]>[0]['spells'], name: string) =>
    spells.tiers.value.flatMap((t) => t.spells).find((x) => x.name === name)!

  it('Hungering Shadows (p. 46): after a shadow’s crit, the next tiered spell costs no Pilfered Power', () => {
    const sheet = onTurn(hero('shadowmancer', 4, 0, ['Hungering Shadows']), 4)
    addSummon(sheet, 4, 'shadow-minion')
    commandMinions(sheet, 4, () => 0.99)
    play(sheet, 4, ({ spells, said }) => {
      expect(spell(spells, 'Shadow Trap').cost).toBe('free')
      spells.cast(spell(spells, 'Shadow Trap'))
      expect(said.at(-1)).toContain('Hungering Shadows')
      expect(spell(spells, 'Shadow Trap').cost).toBe('1 use')
    })
    expect(sheet.resource.count).toBe(0)
  })

  it('Shadowfrost (p. 47): a Shadow Blast hit Slows the target (Hampered on the Target row)', () => {
    const sheet = onTurn(hero('shadowmancer', 7, 'abyssal-depths'), 7)
    play(sheet, 7, ({ spells }) => {
      rolling(0.5, () => spells.cast(spell(spells, 'Shadow Blast'), false, undefined, true))
      expect(useAttackTarget().value.hampered).toBe(true)
    })
  })

  it('Vengeful Blast (p. 46) is a reaction: once a round, however many minions die (Core p. 14)', () => {
    const sheet = onTurn(hero('shadowmancer', 4, 0, ['Vengeful Blast']), 4)
    addSummon(sheet, 4, 'shadow-minion')
    addSummon(sheet, 4, 'shadow-minion')
    endTurn(sheet, 4)
    play(sheet, 4, ({ spells }) => {
      sacrificeMinions(sheet, 1, 4)
      expect(spells.vengeful.value!.why).toBe('')
      rolling(0.5, () => spells.vengefulBlast())
      sacrificeMinions(sheet, 1, 4)
      expect(spells.vengeful.value!.why).toBe('Used this round')
    })
  })
})

describe('Shepherd (Heroes pp. 50–53)', () => {
  const summonSpirit = (sheet: NimbleSheet, level: number) =>
    play(sheet, level, ({ spells }) =>
      spells.cast(
        spells.tiers.value.flatMap((t) => t.spells).find((x) => x.name === 'Lifebinding Spirit')!,
      ),
    )
  const spiritTile = (board: BattleTile[]) => board.find((t) => t.key === 'summon:spirit-heal')

  it('Hasty Companion (p. 52): the spirit acts once for free when summoned', () => {
    const sheet = onTurn(hero('shepherd', 5, 0, ['Hasty Companion']), 5)
    summonSpirit(sheet, 5)
    sheet.summons.find((x) => x.def === 'lifebinding-spirit')!.charges = 3
    const before = actionsLeft(sheet)
    play(sheet, 5, ({ board }) => spiritTile(board)!.use())
    expect(actionsLeft(sheet)).toBe(before)
    play(sheet, 5, ({ board }) => spiritTile(board)!.use())
    expect(actionsLeft(sheet)).toBe(before - 1)
  })

  it('Merciful Healing (p. 53): the spirit acts for free while you are Dying only 1/round', () => {
    const sheet = onTurn(hero('shepherd', 4, 'mercy'), 4)
    play(sheet, 4, ({ spells }) => {
      const find = () =>
        spells.tiers.value.flatMap((t) => t.spells).find((x) => x.name === 'Lifebinding Spirit')!
      spells.setUpcast(find(), 2)
      spells.cast(find())
    })
    sheet.hp = 0
    sheet.dying = true
    sheet.actionsSpent = 0
    const before = actionsLeft(sheet)
    expect(before).toBeGreaterThan(0)
    play(sheet, 4, ({ board }) => {
      spiritTile(board)!.use()
      spiritTile(board)!.use()
    })
    expect(actionsLeft(sheet)).toBe(before - 1)
  })

  it('the spirit can heal outside combat, on the board too (Lifebinding Spirit, p. 50)', () => {
    const sheet = hero('shepherd', 2)
    summonSpirit(sheet, 2)
    play(sheet, 2, ({ board }) => expect(spiritTile(board)!.unavailable).toBe(''))
  })
})

describe('Songweaver (Heroes pp. 56–59)', () => {
  it('Not My Beautiful Faaace! (p. 58) rides on Defend, so it is usable while waiting for your turn', () => {
    const sheet = onTurn(hero('songweaver', 4, 0, ['Not My Beautiful Faaace!']), 4)
    endTurn(sheet, 4)
    play(sheet, 4, ({ tile }) => {
      const t = tile('Not My Beautiful Faaace!')!
      expect(t.unavailable).toBe('')
      expect(t.group).not.toBe('attack')
    })
  })

  it('I’m So Famous! (p. 57): the Inspiration sent at level 20 cannot fail; a missed attack rerolls into a hit', () => {
    const singer = hero('songweaver', 20, 'courage')
    const [gift] = inspirationGifts(singer)
    const sheet = onTurn(hero('berserker', 3), 3)
    receiveNimbleAlly(sheet, parseAllyEffect(nimbleAllyCode(gift!.name, gift!.value))!, 'Lark')
    expect(sheet.allyEffects?.[0]).toMatchObject({ key: 'inspiration', sure: true })
    const said: string[] = []
    vi.spyOn(Math, 'random').mockReturnValue(0)
    try {
      withSheet(character(sheet, 'nimble', 3), () => {
        const g = globalThis as unknown as Record<string, (o?: object) => unknown>
        const actions = g.useNimbleActions!({ onResult: (m: string) => said.push(m) }) as {
          attacks: { value: { roll: () => void }[] }
        }
        const { offers } = g.useAllyReroll!() as {
          offers: { value: { use: () => void }[] }
        }
        actions.attacks.value[0]!.roll()
        expect(said.at(-1)).toContain('miss')
        offers.value[0]!.use()
      })
    } finally {
      vi.restoreAllMocks()
    }
    expect(said.at(-2)).toContain('the 1 rerolled to 2')
    expect(said.at(-2)).toContain('can’t fail')
    expect(said.at(-1)).not.toContain('miss')
  })
})

describe('Stormshifter (Heroes pp. 62–65)', () => {
  const spell = (sp: Spells, name: string) =>
    sp.tiers.value.flatMap((t) => t.spells).find((x) => x.name === name)!

  it('Primordial Force (p. 64): a lightning spell for 2+ mana counts the +WIL in its damage total', () => {
    const sheet = onTurn(hero('stormshifter', 11, 'sky-storm'), 11)
    const wil = sheet.stats.WIL
    play(sheet, 11, ({ spells, said }) => {
      const s = spells.spellAttacks.value.find(
        (a) => a.spell.school === 'lightning' && a.spell.tier >= 2 && a.why === '',
      )!
      rolling(0.6, () => s.run())
      expect(said.at(-1)).toContain(`+${wil} Primordial Force`)
    })
  })

  it('Unleash the Beast (p. 65) waits for a miss, then the attack is rolled again as a free crit', () => {
    const sheet = onTurn(hero('stormshifter', 7, 'fang-claw'), 7)
    play(sheet, 7, ({ tile, actions, said }) => {
      expect(tile('Unleash the Beast')!.unavailable).toBe('Miss an attack first')
      rolling(0, () => actions.attacks.value[0]!.roll())
      expect(said.at(-1)).toContain('miss')
    })
    const left = actionsLeft(sheet)
    play(sheet, 7, ({ tile, actions, said }) => {
      tile('Unleash the Beast')!.use()
      rolling(0, () => actions.attacks.value[0]!.roll())
      expect(said.at(-1)).toContain('critical')
    })
    expect(actionsLeft(sheet)).toBe(left)
  })

  it('Archdruid (p. 63): entering a form makes one spell up to tier 4 free, 1/encounter', () => {
    const sheet = onTurn(hero('stormshifter', 20, 'sky-storm'), 20)
    play(sheet, 20, ({ tile }) =>
      expect(tile('Archdruid')!.unavailable).toBe('Enter or leave a Beastshift form first'),
    )
    applyEffect(sheet, 20, 'Fearsome Beast')
    const mana = sheet.mana.current
    const left = actionsLeft(sheet)
    play(sheet, 20, ({ spells }) => {
      const fly = spell(spells, 'Fly')
      expect(fly.alts.find((a) => a.key === 'gift')?.label).toBe('Cast · free (Archdruid)')
      spells.cast(fly, false, 'gift')
    })
    expect([sheet.mana.current, actionsLeft(sheet)]).toEqual([mana, left])
    endEffect(sheet, 'Fearsome Beast')
    play(sheet, 20, ({ spells }) =>
      expect(spell(spells, 'Fly').alts.find((a) => a.key === 'gift')?.why).toBe(
        'Used this encounter',
      ),
    )
  })

  it('Stormborn (2) (p. 63): ending Beastshift lets you cast a cantrip for free, once', () => {
    const sheet = onTurn(hero('stormshifter', 13, 'fang-claw'), 13)
    applyEffect(sheet, 13, 'Fearsome Beast')
    endEffect(sheet, 'Fearsome Beast')
    const left = actionsLeft(sheet)
    play(sheet, 13, ({ spells, said }) => {
      const cantrip = spells.tiers.value[0]!.spells[0]!
      expect(cantrip.alts.map((a) => a.label)).toContain('Cast · free (Stormborn)')
      spells.cast(cantrip, false, 'gift')
      expect(said.at(-1)).toContain('free, no actions or mana (Stormborn)')
      expect(spell(spells, cantrip.name).alts.some((a) => a.key === 'gift')).toBe(false)
    })
    expect(actionsLeft(sheet)).toBe(left)
  })

  it('Raging Tempest (p. 64): a tiered spell’s crit readies a free cantrip', () => {
    const sheet = onTurn(hero('stormshifter', 7, 'sky-storm'), 7)
    play(sheet, 7, ({ spells, said }) => {
      const s = spells.spellAttacks.value.find(
        (a) => a.spell.tier >= 1 && a.why === '' && /Single/.test(a.spell.cast),
      )!
      let n = 0
      vi.spyOn(Math, 'random').mockImplementation(() => (n++ ? 0.3 : 0.99))
      try {
        s.run()
      } finally {
        vi.restoreAllMocks()
      }
      expect(said.at(-1)).toContain('Raging Tempest')
    })
    play(sheet, 7, ({ spells }) =>
      expect(spells.tiers.value[0]!.spells[0]!.alts.map((a) => a.label)).toContain(
        'Cast · free (Raging Tempest)',
      ),
    )
  })
})

describe('Zephyr (Heroes pp. 68–71)', () => {
  const zephyr = (level: number, sub: string | number = 0) => {
    const sheet = hero('zephyr', level, sub)
    sheet.inEncounter = true
    rollInitiative(sheet, level, faces(20, 10))
    return onTurn(sheet, level)
  }

  it('Windstep (p. 68) moves on your turn, so it waits while it isn’t', () => {
    const sheet = zephyr(5)
    endTurn(sheet, 5)
    play(sheet, 5, ({ tile }) => expect(tile('Windstep')!.unavailable).toBe('Not your turn'))
  })

  it('Slipstream (p. 68) is a Defend: not a 2nd one in a round (Core p. 8); its attack misses', () => {
    const sheet = zephyr(5)
    endTurn(sheet, 5)
    play(sheet, 5, ({ tile }) => tile('Defend')!.use())
    const bursts = sheet.resource.count
    play(sheet, 5, ({ tile }) => {
      expect(tile('Slipstream')!.unavailable).toBe('Defended this round')
      tile('Slipstream')!.use()
    })
    expect(sheet.resource.count).toBe(bursts)

    const other = zephyr(5)
    endTurn(other, 5)
    play(other, 5, ({ tile }) => tile('Slipstream')!.use())
    expect(incomingHit(other, 12).taken).toBe(0)
  })

  it('Chain Reaction (p. 71) waits for a crit', () => {
    const sheet = zephyr(11, 'flame')
    play(sheet, 11, ({ tile }) => expect(tile('Chain Reaction')!.unavailable).toBe('Crit first'))
  })

  it('Burning Soul (p. 71) doubles Blazing Speed’s fire', () => {
    const sheet = hero('zephyr', 15, 'flame')
    const n = sheet.stats.STR + sheet.stats.DEX
    expect(blazingBurn(sheet, false)).toContain(`take ${2 * n} fire`)
  })
})

describe('Artificer (Artificer 1.7 pp. 3–4, 13)', () => {
  it('Percussive Maintenance (p. 4) heads off a Thunder Gauntlets mishap too', () => {
    const sheet = onTurn(hero('artificer', 6, 'inventor'), 6)
    sheet.resource.count = 4
    const gauntlets = sheet.attacks.find((a) => a.name === 'Thunder Gauntlets')!
    const out = resourceOnAttack(
      sheet,
      6,
      { name: gauntlets.name, melee: false, props: gauntlets.props },
      { miss: false, crit: false, total: 6, bonus: 0, dice: [4] },
      2,
      faces(6, 2, 5),
    )
    expect(out.note).toContain('Percussive Maintenance: a 2 raised to 3')
    expect(out.note).not.toContain('Mishap!')
    expect(out.extra).toBe(8)
  })

  it('gadgets (p. 9) are used like anything in combat, for 1 action on your turn (Core p. 7)', () => {
    const sheet = onTurn(hero('artificer', 3, 0, ['Homing Missile', 'Stim Pack']), 3)
    play(sheet, 3, ({ tile }) => expect(tile('Homing Missile')!.actions).toBe(1))
    endTurn(sheet, 3)
    play(sheet, 3, ({ tile }) => {
      expect(tile('Homing Missile')!.unavailable).toBe('Not your turn')
      expect(tile('Stim Pack')!.unavailable).toBe('Not your turn')
    })
  })

  it('Improvised Tinkering (p. 11) lets a spent gadget be used once more without a charge; Always Be Prepared! skips its action', () => {
    const sheet = onTurn(hero('artificer', 11, 'gadgeteer', ['Homing Missile']), 11)
    play(sheet, 11, ({ tile }) => {
      expect(tile('Always Be Prepared!')!.unavailable).toBe('Use Improvised Tinkering first')
      while (tile('Homing Missile')!.unavailable === '') tile('Homing Missile')!.use()
      sheet.actionsSpent = 0
    })
    const spent = { ...sheet.uses }
    play(sheet, 11, ({ tile, said }) => {
      tile('Improvised Tinkering')!.use()
      tile('Always Be Prepared!')!.use()
      expect(tile('Homing Missile')!.unavailable).toBe('')
      tile('Homing Missile')!.use()
      expect(said.at(-1)).toContain('Improvised Tinkering: no charge, no actions')
      expect(tile('Homing Missile')!.unavailable).not.toBe('')
    })
    expect(sheet.actionsSpent).toBe(0)
    const missile = Object.keys(spent).find((k) => k.startsWith('Homing Missile'))!
    expect(sheet.uses[missile]).toEqual(spent[missile])
  })

  it('Grand Mechanist (p. 4): a Manablade on d20 Mana Dice crits on a 20, not on the old die’s max', () => {
    const sheet = onTurn(hero('artificer', 20, 'inventor', ['Manablade']), 20)
    sheet.resource.count = 4
    play(sheet, 20, ({ tile }) => tile('Grand Mechanist')!.use())
    const said = operateInvention(sheet, 20, 'Manablade', 1, faces(20, 12, 5))
    expect(said).toContain('1d20 (12)')
    expect(said).not.toContain('critical')
  })
})

describe('Beastmaster (Heroes pp. 80–81)', () => {
  const medium = (level: number) => {
    const sheet = hero('hunter', level, 'beastmaster')
    swapPoolOption(sheet, 'Small Companion', 'Medium Companion', level)
    return onTurn(sheet, level)
  }

  it('Ferocious (p. 81): a crit on your quarry sends the Medium Companion in again for LVL, moving 4 at L7', () => {
    const sheet = medium(7)
    expect(afterAttack(sheet, 7, { melee: true, miss: false, crit: true, quarry: true })).toContain(
      'Ferocious: your companion attacks again for 7 damage (ignoring armor); you may move up to 4 spaces',
    )
    expect(
      afterAttack(sheet, 7, { melee: true, miss: false, crit: false, quarry: true }),
    ).not.toContain('Ferocious')
  })

  it('Protect Me! (p. 81): the Medium Companion attacks first when you Defend', () => {
    const sheet = medium(5)
    endTurn(sheet, 5)
    play(sheet, 5, ({ tile, said }) => {
      rolling(0.5, () => tile('Defend')!.use())
      expect(said.at(-1)).toContain(
        'your companion first attacks the attacker for 8 damage (1d4+5)',
      )
    })
  })
})
