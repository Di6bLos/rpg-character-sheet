import { describe, expect, it } from 'vitest'
import type { NimbleSheet } from '../types/sheets'
import { castSpell } from '../utils/nimblePlay'
import { defaultSheet } from '../utils/sheetDefaults'
import { upgradesFor } from '../utils/nimbleUpgrades'

const sheet = (): NimbleSheet => ({
  ...defaultSheet('nimble'),
  classSlug: 'commander',
  stats: { STR: 3, DEX: 1, INT: 2, WIL: 0 },
  abilities: [
    { name: 'Face Me!', src: 'Commander', desc: 'Taunt an enemy.' },
    { name: 'Louder!', src: 'Commander', desc: 'Face Me! also pulls the enemy 2 spaces.' },
  ],
})

describe('upgradesFor (the "Upgraded by" the sheet cards and battle tiles list)', () => {
  it('lists other abilities naming the target', () => {
    expect(upgradesFor(sheet(), { target: 'Face Me!' }).map((m) => m.ability)).toEqual(['Louder!'])
    expect(upgradesFor(sheet(), { target: 'Louder!' })).toEqual([])
  })

  it('puts a spell enchanting the weapon first, on weapons only', () => {
    const s = sheet()
    castSpell(s, 'Enchant Weapon', 0, 3, 3)
    expect(upgradesFor(s, { target: 'Hand Axe', weapon: 'Slashing' })[0]).toMatchObject({
      name: 'Enchant Weapon (+6)',
      ability: 'Enchant Weapon',
    })
    expect(upgradesFor(s, { target: 'Face Me!' }).map((m) => m.ability)).toEqual(['Louder!'])
  })

  it('lists nothing without a target or summon', () => {
    expect(upgradesFor(sheet(), {})).toEqual([])
  })
})
