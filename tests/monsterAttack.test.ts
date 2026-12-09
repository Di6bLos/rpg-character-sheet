import { describe, expect, it } from 'vitest'
import type { StatBlock } from '~/types'
import { BESTIARY } from '~/data/nimble/bestiary'
import { CAIRN_BESTIARY } from '~/data/nimble/bestiaryCairn'
import { bestiaryRows } from '~/utils/bestiary'
import { rollNimble } from '~/utils/dice'
import { monsterRollKind } from '~/utils/monsterAttack'

const seq = (...values: number[]) => {
  let i = 0
  // rollDie: 1 + floor(rng * sides); for a d6 value v, rng = (v - 1) / 6.
  return () => (values[i++]! - 1) / 6
}
const d6 = { count: 1, sides: 6, mod: 2 }

describe('monsterRollKind', () => {
  it('rolls actions as attacks', () => {
    expect(monsterRollKind('Actions', { n: 'Stab', t: '1d6+2 (or Shoot, Range 8).' })).toBe(
      'attack',
    )
    expect(monsterRollKind('Bloodied', { n: 'Rend', t: '2d8+8 damage.' })).toBe('attack')
  })

  it('rolls traits, saves, areas, heals and never-miss attacks as plain dice', () => {
    expect(monsterRollKind('Traits', { n: 'Burning Aura', t: '1d6 fire damage.' })).toBe('plain')
    expect(
      monsterRollKind('Actions', { n: 'Slam', t: 'DC 14 DEX save or take 1d12+20 damage.' }),
    ).toBe('plain')
    expect(monsterRollKind('Actions', { n: 'Traps', t: 'BEEES! 5d4 damage (doesn’t miss).' })).toBe(
      'plain',
    )
    expect(monsterRollKind('Actions', { n: 'Breath', t: '3d6 to creatures in a cone.' })).toBe(
      'plain',
    )
  })

  it('reads the attack from its initial text, not an on-hit or on-crit rider', () => {
    const riders = [
      '2d6+8. On crit: DC 11 WIL save or possessed until the end of its next turn.',
      "2d8+9. On crit: the target's soul is torn: it can't regain HP until a Safe Rest.",
      '1d6+4. On crit: the blood spray heals it by the damage dealt.',
      '1d4+2. On hit: DC 14 WIL save or Dazed and Frightened. Then move 6.',
    ]
    for (const t of riders) expect(monsterRollKind('Actions', { n: 'Strike', t }), t).toBe('attack')
    expect(
      monsterRollKind('Actions', {
        n: 'Flare',
        t: 'DC 15 DEX save or take 3d10+5 fire damage. On a failed save: gear burns.',
      }),
    ).toBe('plain')
  })

  it('gives every bestiary entry with an on-crit rider a roll that can crit', () => {
    for (const r of bestiaryRows([...BESTIARY, ...CAIRN_BESTIARY]))
      for (const s of r.stat_block.sections ?? [])
        if (!/^traits?$/i.test(s.title))
          for (const it of s.items)
            if (/\bon (a )?crit\b/i.test(it.t))
              expect(monsterRollKind(s.title, it, r.stat_block), `${r.name}: ${it.n}`).toBe(
                'attack',
              )
  })

  it('never crits for minions and flunkies', () => {
    expect(monsterRollKind('Actions', { n: 'Stab', t: '1d6 (follows minion rules).' })).toBe(
      'nocrit',
    )
    const minion: StatBlock = { top: [['HP', 'Minion']], sections: [] }
    expect(monsterRollKind('Actions', { n: 'Bite', t: '1d4.' }, minion)).toBe('nocrit')
    const flunky: StatBlock = {
      sections: [{ title: 'Traits', items: [{ n: 'Flunky', t: 'Can’t crit.' }] }],
    }
    expect(monsterRollKind('Actions', { n: 'Club', t: '1d6+1.' }, flunky)).toBe('nocrit')
  })
})

describe('rollNimble noCrit', () => {
  it('still misses on a 1', () => {
    expect(rollNimble(d6, null, seq(1), 0, { noCrit: true })).toMatchObject({
      miss: true,
      total: 0,
    })
  })

  it('takes a max as its value without exploding', () => {
    expect(rollNimble(d6, null, seq(6, 6), 0, { noCrit: true })).toMatchObject({
      miss: false,
      crit: false,
      total: 8,
    })
  })

  it('explodes a max for a normal monster attack', () => {
    expect(rollNimble(d6, null, seq(6, 3))).toMatchObject({ crit: true, total: 11 })
  })
})
