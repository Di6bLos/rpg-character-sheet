import { describe, expect, it } from 'vitest'
import { classBySlug } from '../data/nimble/classes'
import type { NimbleSheet } from '../types/sheets'
import { applyNimbleLevel, swapPoolOption } from '../utils/nimbleBuild'
import { heroArmor } from '../utils/nimbleConditions'
import {
  adjustItem,
  inventionLock,
  inventoryDeleted,
  removeItem,
  wearItem,
} from '../utils/nimbleItems'
import {
  armorNow,
  initiativeRoll,
  inventorySlots,
  takeDamage,
  triggerWhy,
} from '../utils/nimblePlay'
import { normalizeSheet } from '../utils/sheetDefaults'
import { levelTo } from '../utils/nimbleAutoBuild'
import { build, pickLevel } from './helpers/nimble'

const artificer = classBySlug('artificer')!

function withJerkin(): NimbleSheet {
  const sheet = build(artificer)
  const picks = pickLevel(sheet, 2)
  const eureka = Object.keys(picks).find((k) => k.includes('eureka'))!
  picks[eureka] = ['Aethertuned Jerkin']
  applyNimbleLevel(sheet, 2, { hpGain: 5, statBumps: {}, picks })
  return sheet
}

const row = (sheet: NimbleSheet, name: string) => sheet.inventory.find((i) => i.name === name)!
const has = (sheet: NimbleSheet, name: string) => sheet.abilities.some((a) => a.name === name)
const speed = (sheet: NimbleSheet) => Number.parseInt(sheet.speed, 10)

function takeOffAll(sheet: NimbleSheet, level: number) {
  const worn = sheet.inventory.find((i) => i.worn)
  if (worn) wearItem(sheet, worn, level)
}

describe('Artificer armor inventions', () => {
  it('wears the Aethertuned Jerkin gained at level 2, with its Speed and Initiative', () => {
    const sheet = build(artificer)
    const { INT, DEX } = sheet.stats
    expect(row(sheet, 'Armor Prototype').worn).toBe(true)
    expect(sheet.ac).toBe(INT + DEX)
    const speed0 = speed(sheet)
    const init0 = sheet.initMod

    const leveled = withJerkin()
    expect(row(leveled, 'Aethertuned Jerkin').worn).toBe(true)
    expect(row(leveled, 'Armor Prototype').worn).toBe(false)
    expect(leveled.ac).toBe(1 + INT + DEX)
    expect(speed(leveled)).toBe(speed0 + 1)
    expect(leveled.initMod).toBe(init0 + 1)
    expect(armorNow(leveled, 2).value).toBe(1 + INT + DEX)
    expect(heroArmor(leveled.ac)).toBe(1 + INT + DEX)
    const { total } = initiativeRoll(leveled, 2, () => 0)
    expect(total).toBe(1 + init0 + 1)
  })

  it('puts on the better Manaforged Plate when gained, swaps armor and goes unarmored at level 7', () => {
    const sheet = withJerkin()
    levelTo(sheet, 7, artificer.subclasses[0]!.slug, undefined, 2)
    const level = 7
    if (!has(sheet, 'Manaforged Plate'))
      expect(swapPoolOption(sheet, 'Manabolt Cannon', 'Manaforged Plate', level)).toBe(true)
    const { INT, DEX, STR } = sheet.stats
    expect(row(sheet, 'Manaforged Plate').worn).toBe(true)
    expect(sheet.ac).toBe(8 + STR)

    takeOffAll(sheet, level)
    const bare = sheet.ac
    const speed0 = speed(sheet)
    const init0 = sheet.initMod
    expect(sheet.wornPerks).toBeUndefined()

    expect(wearItem(sheet, row(sheet, 'Aethertuned Jerkin'), level)).toMatch(
      /^Wearing Aethertuned Jerkin: Armor \d+ .*\+1 Speed, \+\d+ Initiative\./,
    )
    const sensors = has(sheet, 'Aethertuned Jerkin: Passive Sensors') ? INT : 0
    expect(sheet.ac).toBe(bare - DEX + 1 + INT + DEX)
    expect(speed(sheet)).toBe(speed0 + 1)
    expect(sheet.initMod).toBe(init0 + 1 + sensors)

    wearItem(sheet, row(sheet, 'Manaforged Plate'), level)
    const deflectors = has(sheet, 'Manaforged Plate: Angled Deflectors') ? 2 : 0
    expect(row(sheet, 'Aethertuned Jerkin').worn).toBe(false)
    expect(sheet.ac).toBe(bare - DEX + 8 + STR + deflectors)
    expect(speed(sheet)).toBe(speed0)
    expect(sheet.initMod).toBe(init0)

    wearItem(sheet, row(sheet, 'Manaforged Plate'), level)
    expect(sheet.ac).toBe(bare)
    expect(speed(sheet)).toBe(speed0)
    expect(sheet.initMod).toBe(init0)
  })

  it('takes the Jerkin away on Reconfigure! and puts the Prototype back on', () => {
    const sheet = withJerkin()
    const { INT, DEX } = sheet.stats
    const speed0 = speed(sheet) - 1
    expect(swapPoolOption(sheet, 'Aethertuned Jerkin', 'Manablade', 2)).toBe(true)
    expect(sheet.inventory.some((i) => i.name === 'Aethertuned Jerkin')).toBe(false)
    expect(row(sheet, 'Armor Prototype').worn).toBe(true)
    expect(sheet.ac).toBe(INT + DEX)
    expect(speed(sheet)).toBe(speed0)
  })

  it('gives an existing save its Jerkin row, worn', () => {
    const sheet = withJerkin()
    const init = sheet.initMod - 1
    const { INT, DEX } = sheet.stats
    const old = {
      ...JSON.parse(JSON.stringify(sheet)),
      rulesVersion: 4,
      ac: INT + DEX,
      initMod: init,
      speed: String(speed(sheet) - 1),
      inventory: sheet.inventory
        .filter((i) => i.name !== 'Aethertuned Jerkin')
        .map(({ worn: _worn, ...i }) => i),
    }
    delete old.wornPerks
    delete old.wornTracked
    const loaded = normalizeSheet('nimble', old)
    expect(row(loaded, 'Aethertuned Jerkin').worn).toBe(true)
    expect(loaded.ac).toBe(1 + INT + DEX)
    expect(loaded.initMod).toBe(init + 1)
  })

  it("can't be dropped from the inventory and takes no slots", () => {
    const sheet = withJerkin()
    const jerkin = row(sheet, 'Aethertuned Jerkin')
    expect(inventionLock(sheet, jerkin)).toBe(
      'Class invention — comes from your Artificer features',
    )
    adjustItem(sheet, jerkin, -1, 2)
    expect(sheet.inventory).toContain(jerkin)
    expect(jerkin.qty).toBe('1')
    expect(removeItem(sheet, jerkin, 2)).toBe(false)

    const before = [...sheet.inventory]
    sheet.inventory = before.filter((i) => i !== jerkin && i.name !== 'Wrench')
    expect(inventoryDeleted(sheet, before, 2)).toBe(true)
    expect(sheet.inventory.map((i) => i.name)).toEqual(
      before.filter((i) => i.name !== 'Wrench').map((i) => i.name),
    )
    expect(jerkin.worn).toBe(true)

    const used = inventorySlots(sheet).used
    sheet.inventory = sheet.inventory.filter(
      (i) => !['Aethertuned Jerkin', 'Armor Prototype'].includes(i.name),
    )
    expect(inventorySlots(sheet).used).toBe(used)
  })

  it("Chronoshard Modulator's crit gain works only while the Jerkin is worn", () => {
    const sheet = withJerkin()
    const name = 'Aethertuned Jerkin: Chronoshard Modulator'
    const desc = '(1/encounter) When crit, gain 1 action.'
    sheet.abilities.push({ name, src: 'Artificer', desc, level: 2 })
    expect(triggerWhy(sheet, name, desc)).toBe('')
    expect(takeDamage(sheet, 1, 2, true)).toContain('Chronoshard Modulator')

    wearItem(sheet, row(sheet, 'Armor Prototype'), 2)
    expect(triggerWhy(sheet, name, desc)).toBe('Wear the Aethertuned Jerkin')
    expect(takeDamage(sheet, 1, 2, true)).not.toContain('Chronoshard Modulator')
  })
})
