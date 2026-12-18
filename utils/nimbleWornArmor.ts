// A Nimble hero's Armor from what they wear (Core p. 33): which items are armor or shields,
// their formulas, and the total with ancestry, background and ability armor. Kept apart from
// utils/nimbleItems.ts so utils/nimbleBuild.ts (which nimbleItems imports) can re-sync Armor
// after a level-up without an import cycle.
import { ancestryBySlug } from '~/data/nimble/ancestries'
import { backgroundBySlug } from '~/data/nimble/backgrounds'
import { classBySlug } from '~/data/nimble/classes'
import { BASE_SPEED, armorByName } from '~/data/nimble/core'
import { magicItemByName } from '~/data/nimble/items'
import type { CustomItem, InventoryItem, NimbleSheet, NimbleStat } from '~/types/sheets'
import { sign } from '~/utils/dice'
import { abilityArmor } from '~/utils/nimbleArmor'
import { abilityBaseName, classFlagAt } from '~/utils/nimbleClassRules'

export function armorValue(formula: string, stats: NimbleSheet['stats']): number | null {
  const cap = Number(/\(max (\d+)\)/.exec(formula)?.[1] ?? Number.POSITIVE_INFINITY)
  const terms = formula
    .replace(/\(.*?\)/g, '')
    .replace(/\s+/g, '')
    .split('+')
    .filter(Boolean)
  if (!terms.length) return null
  let total = 0
  for (const t of terms) {
    if (/^\d+$/.test(t)) total += Number(t)
    else if (t === 'STR' || t === 'DEX' || t === 'INT' || t === 'WIL')
      total += Math.min(cap, stats[t])
    else return null
  }
  return total
}

/** An invention worn as armor says so in its ability text (Armor Prototype: "Armor: INT+DEX."). */
export const INVENTION_ARMOR = /^Armor: ([\dA-Z+]+)\./
/** Speed a worn armor invention adds (Aethertuned Jerkin: "+1 Speed and +1 Initiative while wearing this armor"). */
export const WORN_SPEED = /\+(\d+|STR|DEX|INT|WIL) Speed\b/
/** Initiative a worn armor invention or its upgrade adds ("+1 Initiative", Passive Sensors: "+INT to your Initiative."). */
export const WORN_INITIATIVE = /\+(\d+|STR|DEX|INT|WIL) (?:to your )?Initiative\b/
/** Armor an armor invention's upgrade adds while worn (Angled Deflectors: "(Passive) +2 Armor."). */
export const WORN_ARMOR_PLUS = /\(Passive\) \+(\d+) Armor\b/

export interface ArmorPiece {
  shield: boolean
  /** "6+DEX (max 2)", "+2", "INT+DEX". */
  formula: string
  /** Cloth, Leather, Mail, Plate, Shield; Custom, Magic or Invention otherwise. */
  kind: string
  /** STR the book lists as required (Req. N STR); 0 for none. */
  str: number
}

/** What an item gives when worn: book, custom or magic armor or a shield, or an armor invention. */
export function armorPiece(sheet: NimbleSheet, item: InventoryItem): ArmorPiece | null {
  const book = armorByName(item.name)
  if (book)
    return {
      shield: book.kind === 'Shield',
      formula: book.armor,
      kind: book.kind,
      str: book.str ?? 0,
    }
  const c = item.custom
  if ((c?.kind === 'armor' || c?.kind === 'shield') && c.armor?.trim())
    return {
      shield: c.kind === 'shield',
      formula: c.armor,
      kind: c.kind === 'shield' ? 'Shield' : 'Custom',
      str: 0,
    }
  const magic = magicItemByName(item.name)
  if (magic?.armor)
    return {
      shield: magic.kind === 'shield',
      formula: magic.armor,
      kind: magic.kind === 'shield' ? 'Shield' : 'Magic',
      str: 0,
    }
  const formula = sheet.abilities
    .filter((a) => abilityBaseName(a.name) === item.name)
    .map((a) => INVENTION_ARMOR.exec(a.desc)?.[1])
    .findLast(Boolean)
  return formula ? { shield: false, formula, kind: 'Invention', str: 0 } : null
}

/**
 * Whether the class is trained in this kind of armor ("Mail Armor, Shields", "All Armor").
 * Custom and magic armor name no training kind, so they never get the untrained note.
 */
function proficient(training: string, kind: string): boolean {
  if (kind === 'Custom' || kind === 'Magic') return true
  if (/\bAll\b/.test(training)) return true
  if (kind === 'Shield') return /\bShields?\b/.test(training)
  if (kind === 'Invention') return /\bInventions?\b/.test(training)
  return new RegExp(`\\b${kind}\\b`).test(training)
}

/**
 * True once the sheet records what it wears: the builder and Equip set `worn` (taking
 * something off stores `false`), while sheets from before Equip never have the field.
 * `wornTracked` keeps it true after the last row with the field was deleted.
 */
export const tracksWorn = (sheet: NimbleSheet) =>
  !!sheet.wornTracked || sheet.inventory.some((i) => i.worn !== undefined)

/**
 * The hero's Armor from what they wear (Core p. 33): the worn armor's formula, or DEX
 * unarmored (Zephyr: DEX+STR); plus a worn shield and the ancestry, background and ability
 * armor. Iron Defense (2) doubles the whole Armor while unarmored, as the level-ups always
 * have. Notes an unmet STR requirement, armor the class isn't trained in (Defend then costs
 * 1 more action) and a formula it can't read.
 */
export function wornArmor(
  sheet: NimbleSheet,
  level: number,
): { value: number; parts: string[]; notes: string[] } {
  const cls = classBySlug(sheet.classSlug)
  const worn = sheet.inventory
    .filter((i) => i.worn)
    .flatMap((item) => {
      const piece = armorPiece(sheet, item)
      return piece ? [{ item, piece }] : []
    })
  const body = worn.find((w) => !w.piece.shield)
  const shield = worn.find((w) => w.piece.shield)
  const parts: string[] = []
  const notes: string[] = []
  const read = (name: string, formula: string) => {
    const v = armorValue(formula, sheet.stats)
    if (v === null) notes.push(`Can't read ${name}'s armor (“${formula}”): counted as 0.`)
    return v ?? 0
  }
  let value: number
  if (body) {
    value = read(body.item.name, body.piece.formula)
    parts.push(`${body.item.name} ${value}`)
    const upgrades = wornPerks(sheet).armor
    if (upgrades) {
      value += upgrades
      parts.push(`+${upgrades} ${body.item.name} upgrades`)
    }
  } else {
    const str = cls?.armorCalc.addStr ? sheet.stats.STR : 0
    value = sheet.stats.DEX + str
    parts.push(`unarmored ${value}`)
  }
  if (shield) {
    const bonus = read(shield.item.name, shield.piece.formula)
    value += bonus
    parts.push(`${shield.item.name} ${sign(bonus)}`)
  }
  const extra =
    (ancestryBySlug(sheet.ancestrySlug)?.armor ?? 0) +
    (backgroundBySlug(sheet.backgroundSlug)?.armor ?? 0) +
    abilityArmor(sheet)
  if (extra) {
    value += extra
    parts.push(`${sign(extra)} ancestry, background and abilities`)
  }
  if (!body && cls && classFlagAt(cls, level, 'armorDoubled')) {
    value *= 2
    parts.push('×2 Iron Defense')
  }
  for (const { item, piece } of worn) {
    if (piece.str && piece.str > sheet.stats.STR) notes.push(`${item.name} needs ${piece.str} STR.`)
    if (cls && !proficient(cls.armor, piece.kind))
      notes.push(`Not trained in ${item.name}: Defend costs 1 more action.`)
  }
  return { value, parts, notes }
}

/**
 * After anything that changes stats or ability armor (a level-up, a subclass change, going
 * back a level): a hero who marks worn gear has Armor worked out from it again, so it never
 * drifts from what they wear. Sheets from before Equip keep the old incremental Armor.
 */
export function syncWornArmor(sheet: NimbleSheet, level: number) {
  stockArmorInventions(sheet)
  if (tracksWorn(sheet)) sheet.ac = wornArmor(sheet, level).value
  syncWornPerks(sheet)
}

function wornBody(sheet: NimbleSheet): { item: InventoryItem; piece: ArmorPiece } | undefined {
  for (const item of sheet.inventory) {
    if (!item.worn) continue
    const piece = armorPiece(sheet, item)
    if (piece && !piece.shield) return { item, piece }
  }
  return undefined
}

/** The worn armor invention's own text and its upgrades' ("Aethertuned Jerkin: Passive Sensors"). */
function inventionTexts(sheet: NimbleSheet, name: string): string[] {
  return sheet.abilities
    .filter((a) => abilityBaseName(a.name) === name || a.name.startsWith(`${name}: `))
    .map((a) => a.desc)
}

function perkValue(m: RegExpExecArray | null, stats: NimbleSheet['stats']): number {
  const v = m?.[1]
  if (!v) return 0
  return /^\d+$/.test(v) ? Number(v) : (stats[v as NimbleStat] ?? 0)
}

export const ITEM_BONUS_MIN = -5
export const ITEM_BONUS_MAX = 10

/** A custom item's bonus as a whole number from −5 to +10; 0 for anything else. */
export function itemBonus(n: unknown): number {
  const v = Math.trunc(Number(n))
  return Number.isFinite(v) ? Math.max(ITEM_BONUS_MIN, Math.min(ITEM_BONUS_MAX, v)) : 0
}

/** Whether a custom item gives Initiative, damage or a skill bonus while equipped. */
export function hasItemBonus(c: CustomItem | undefined): boolean {
  return !!c && (!!c.initiative || !!c.damage || (!!c.skill && !!c.skillBonus))
}

/** A custom weapon is equipped as an attack; any other item while worn. */
export function itemEquipped(sheet: NimbleSheet, item: InventoryItem): boolean {
  return item.custom?.kind === 'weapon'
    ? sheet.attacks.some((a) => a.name === item.name)
    : !!item.worn
}

/** Custom items with a bonus that are equipped right now. */
export function bonusItems(sheet: NimbleSheet): (InventoryItem & { custom: CustomItem })[] {
  return sheet.inventory.filter(
    (i): i is InventoryItem & { custom: CustomItem } =>
      hasItemBonus(i.custom) && itemEquipped(sheet, i),
  )
}

/**
 * Damage equipped custom items add to a weapon attack: a weapon's own bonus to itself,
 * any other item's (a ring, an amulet) to every weapon attack.
 */
export function itemDamage(
  sheet: NimbleSheet,
  attack: string | undefined,
): { name: string; damage: number }[] {
  return bonusItems(sheet).flatMap((i) => {
    const damage = itemBonus(i.custom.damage)
    if (!damage) return []
    if (i.custom.kind === 'weapon' && i.name !== attack) return []
    return [{ name: i.name, damage }]
  })
}

/** What equipped custom items add to a skill's checks. */
export function itemSkill(sheet: NimbleSheet, skill: string): { name: string; bonus: number }[] {
  return bonusItems(sheet).flatMap((i) => {
    const bonus = i.custom.skill === skill ? itemBonus(i.custom.skillBonus) : 0
    return bonus ? [{ name: i.name, bonus }] : []
  })
}

/**
 * What worn gear adds: the worn armor invention's text and its upgrades' (the Aethertuned
 * Jerkin's +1 Speed and +1 Initiative, Passive Sensors' +INT Initiative, Angled Deflectors'
 * +2 Armor), plus the Initiative of equipped custom items. Book and magic armor add none.
 */
export function wornPerks(sheet: NimbleSheet): {
  armor: number
  speed: number
  initiative: number
} {
  const body = wornBody(sheet)
  const out = { armor: 0, speed: 0, initiative: 0 }
  for (const i of bonusItems(sheet)) out.initiative += itemBonus(i.custom.initiative)
  if (body?.piece.kind !== 'Invention') return out
  for (const text of inventionTexts(sheet, body.item.name)) {
    out.armor += perkValue(WORN_ARMOR_PLUS.exec(text), sheet.stats)
    out.speed += perkValue(WORN_SPEED.exec(text), sheet.stats)
    out.initiative += perkValue(WORN_INITIATIVE.exec(text), sheet.stats)
  }
  return out
}

/**
 * Keeps the saved Speed and Initiative (which the roster, cards and the Initiative roll
 * read) in step with the worn armor invention: `sheet.wornPerks` remembers what was added,
 * so a change adds only the difference and taking it off gives it back.
 */
export function syncWornPerks(sheet: NimbleSheet) {
  const was = sheet.wornPerks ?? { speed: 0, initiative: 0 }
  const now = wornPerks(sheet)
  if (now.speed !== was.speed)
    sheet.speed = String((Number.parseInt(sheet.speed, 10) || BASE_SPEED) + now.speed - was.speed)
  sheet.initMod += now.initiative - was.initiative
  if (now.speed || now.initiative)
    sheet.wornPerks = { speed: now.speed, initiative: now.initiative }
  else delete sheet.wornPerks
}

/** Every armor invention the class can make (Armor Prototype, Manaforged Plate, Aethertuned Jerkin). */
function classArmorInventions(sheet: NimbleSheet): Set<string> {
  const cls = classBySlug(sheet.classSlug)
  if (!cls || !/\bInventions?\b/.test(cls.armor)) return new Set()
  const all = [
    ...cls.pools.flatMap((p) => p.options),
    ...Object.values(cls.levels).flatMap((l) => l?.abilities ?? []),
  ]
  return new Set(all.filter((o) => INVENTION_ARMOR.test(o.desc)).map((o) => o.name))
}

/**
 * Armor inventions are carried as inventory rows, so Equip can wear them: a class that
 * makes armor (the Artificer, armor "Inventions") gets a row for each one the hero has
 * and loses the rows of ones they no longer have (a level-down, Reconfigure!). Only 1
 * kind of armor can be worn at a time (Artificer p. 7), so a new one is put on when
 * nothing is worn or it gives more Armor than what is. Returns whether anything changed.
 */
export function stockArmorInventions(sheet: NimbleSheet): boolean {
  const kinds = classArmorInventions(sheet)
  if (!kinds.size) return false
  const held = new Set(
    sheet.abilities.map((a) => abilityBaseName(a.name)).filter((n) => kinds.has(n)),
  )
  const lost = sheet.inventory.filter((i) => kinds.has(i.name) && !held.has(i.name))
  const missing = [...held].filter((n) => !sheet.inventory.some((i) => i.name === n))
  if (!lost.length && !missing.length) return false
  adoptStartingWorn(sheet)
  const tracked = tracksWorn(sheet)
  sheet.inventory = [
    ...sheet.inventory.filter((i) => !lost.some((l) => l.name === i.name)),
    ...missing.map((name) => ({ name, qty: '1', worn: false })),
  ]
  if (tracked && !tracksWorn(sheet)) sheet.wornTracked = true
  const armorOf = (item: InventoryItem) => {
    const piece = armorPiece(sheet, item)
    return piece && !piece.shield ? (armorValue(piece.formula, sheet.stats) ?? 0) : null
  }
  const body = wornBody(sheet)
  const pool = sheet.inventory.filter((i) => (body ? missing : [...held]).includes(i.name))
  const best = pool.reduce<InventoryItem | null>((top, i) => {
    const v = armorOf(i)
    return v !== null && (top === null || v > (armorOf(top) ?? 0)) ? i : top
  }, null)
  if (best && (!body || (armorOf(best) ?? 0) > (armorOf(body.item) ?? 0)))
    sheet.inventory = sheet.inventory.map((i) =>
      i === best ? { ...i, worn: true } : i.worn && armorOf(i) !== null ? { ...i, worn: false } : i,
    )
  return true
}

/**
 * A sheet from before Equip has no worn flags, though its Armor assumed the starting armor
 * and shield: mark the first body armor and first shield worn, as the builder does, so a
 * first Equip doesn't treat the hero as unarmored.
 */
export function adoptStartingWorn(sheet: NimbleSheet) {
  if (tracksWorn(sheet)) return
  let body = false
  let shield = false
  sheet.inventory = sheet.inventory.map((i) => {
    const piece = armorPiece(sheet, i)
    if (!piece) return i
    if (piece.shield ? shield : body) return i
    if (piece.shield) shield = true
    else body = true
    return { ...i, worn: true }
  })
}

/**
 * The class that makes this inventory row, when it is one of the hero's class inventions
 * (Armor Prototype, Thunder Gauntlets Prototype, Aethertuned Jerkin): the row stands for
 * a class feature they have, so it can't be dropped and takes no inventory slots. ''
 * for anything else.
 */
export function classInvention(sheet: NimbleSheet, item: InventoryItem): string {
  const cls = classBySlug(sheet.classSlug)
  if (!cls || item.custom || !/\bInventions?\b/.test(`${cls.armor} ${cls.weapons}`)) return ''
  return sheet.abilities.some((a) => abilityBaseName(a.name) === item.name) ? cls.name : ''
}

/**
 * An armor invention's features and upgrades work only while it is worn (Only 1 kind of
 * armor at a time, Artificer p. 7): "Wear the Manaforged Plate" for the Plate's Autoshields,
 * Defend rider or Ablative Coating while the Jerkin (or nothing) is on. '' otherwise, and
 * for sheets that don't record what they wear.
 */
export function armorNeeded(sheet: NimbleSheet, abilityName: string): string {
  const kinds = classArmorInventions(sheet)
  const base = abilityBaseName(abilityName)
  const armor = kinds.has(base) ? base : [...kinds].find((k) => abilityName.startsWith(`${k}: `))
  if (!armor || !tracksWorn(sheet) || wornBody(sheet)?.item.name === armor) return ''
  return `Wear the ${armor}`
}
