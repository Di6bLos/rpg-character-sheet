import { classBySlug } from '~/data/nimble/classes'
import { ARMOR, GEAR, WEAPONS, armorByName, gearByName, weaponByName } from '~/data/nimble/core'
import { MAGIC_ITEMS, SCROLL_RULES, WAND_RULES, magicItemByName } from '~/data/nimble/items'
import type {
  CustomItem,
  CustomItemEffect,
  CustomItemEffectKind,
  InventoryItem,
  NimbleAttack,
  NimbleSheet,
} from '~/types/sheets'
import { parsePrice } from '~/utils/coins'
import { parseDice, rollDie, sign, type Rng } from '~/utils/dice'
import { classMeleeDamage, weaponAttack } from '~/utils/nimbleBuild'
import {
  adoptStartingWorn,
  armorPiece,
  armorValue,
  classInvention,
  hasItemBonus,
  itemBonus,
  syncWornPerks,
  tracksWorn,
  wornArmor,
  wornPerks,
} from '~/utils/nimbleWornArmor'

export { armorPiece, armorValue, classInvention, hasItemBonus, wornArmor }
export { ITEM_BONUS_MAX, ITEM_BONUS_MIN, itemEquipped } from '~/utils/nimbleWornArmor'
export type { ArmorPiece } from '~/utils/nimbleWornArmor'

export const SPELL_SCROLL = 'Spell Scroll'

export interface CatalogGroup {
  label: string
  items: { name: string; hint: string }[]
}

export function catalog(): CatalogGroup[] {
  const armor = (kind: 'shield' | 'armor') =>
    ARMOR.filter((a) => (kind === 'shield') === (a.kind === 'Shield')).map((a) => ({
      name: a.name,
      hint: [a.kind === 'Shield' ? `${a.armor} Armor` : a.armor, a.cost]
        .filter(Boolean)
        .join(' · '),
    }))
  return [
    {
      label: 'Weapons',
      items: WEAPONS.filter((w) => w.cost).map((w) => ({
        name: w.name,
        hint: `${w.dice}+${w.stat} · ${w.cost}`,
      })),
    },
    { label: 'Armor', items: armor('armor') },
    { label: 'Shields', items: armor('shield') },
    { label: 'Gear', items: GEAR.map((g) => ({ name: g.name, hint: g.cost ?? '' })) },
    {
      label: 'Magic items',
      items: [
        ...MAGIC_ITEMS.filter((m) => m.kind !== 'wand').map((m) => ({
          name: m.name,
          hint: m.rarity,
        })),
        { name: SPELL_SCROLL, hint: 'single use' },
      ],
    },
    {
      label: 'Wands',
      items: MAGIC_ITEMS.filter((m) => m.kind === 'wand').map((m) => ({
        name: m.name,
        hint: m.rarity,
      })),
    },
  ]
}

/** A book item's price in copper (Core p. 33 lists weapons, armor and gear); 0 when none. */
export function bookPrice(name: string): number {
  return parsePrice(
    weaponByName(name)?.cost ?? armorByName(name)?.cost ?? gearByName(name)?.cost ?? '',
  )
}

export function bookItem(name: string): InventoryItem | null {
  const known =
    weaponByName(name) ??
    armorByName(name) ??
    gearByName(name) ??
    magicItemByName(name) ??
    (name === SPELL_SCROLL ? name : null)
  if (!known) return null
  const armor = armorByName(name)
  const magic = magicItemByName(name)
  const tag = weaponByName(name)
    ? 'Weapon'
    : armor
      ? armor.kind === 'Shield'
        ? 'Shield'
        : 'Armor'
      : magic || name === SPELL_SCROLL
        ? 'Magic'
        : undefined
  return { name, qty: '1', ...(tag ? { tag } : {}) }
}

export const DAMAGE_TYPES = [
  'Slashing',
  'Piercing',
  'Bludgeoning',
  'Fire',
  'Cold',
  'Lightning',
  'Radiant',
  'Necrotic',
  'Psychic',
  'Poison',
  'Acid',
]

export const ITEM_EFFECTS: {
  kind: CustomItemEffectKind
  label: string
  weapon: boolean
  dice?: string
  type?: string
  condition?: string
}[] = [
  { kind: 'hit', label: 'Extra damage on a hit', weapon: true, dice: '1d4', type: 'Fire' },
  { kind: 'crit', label: 'Extra damage on a crit', weapon: true, dice: '1d6', type: 'Fire' },
  { kind: 'condition', label: 'Condition on a crit', weapon: true, condition: 'Prone' },
  { kind: 'heal', label: 'Heal on a hit', weapon: true, dice: '1d4' },
  { kind: 'resist', label: 'Resistance', weapon: false, type: 'Fire' },
  { kind: 'returning', label: 'Returns when thrown', weapon: true },
  { kind: 'light', label: 'Sheds light', weapon: false },
]

export function itemEffectText(e: CustomItemEffect): string {
  const type = e.type?.toLowerCase() ?? ''
  switch (e.kind) {
    case 'hit':
      return `+${e.dice} ${type} damage on a hit`
    case 'crit':
      return `+${e.dice} ${type} damage on a crit`
    case 'condition':
      return `On a crit, the target is ${e.condition}`
    case 'heal':
      return `On a hit, heal ${e.dice} HP`
    case 'resist':
      return `Resistance to ${type} damage`
    case 'returning':
      return 'Returns to your hand after it is thrown'
    case 'light':
      return 'Sheds light 6 spaces around it'
  }
}

export function rollRiders(
  riders: string[],
  rng: Rng = Math.random,
  doubled = '',
): { total: number; note: string } {
  let total = 0
  const parts: string[] = []
  for (const rider of riders) {
    const [dice = '', ...type] = rider.split(' ')
    const expr = parseDice(dice)
    if (!expr) continue
    let sum = expr.mod
    for (let i = 0; i < expr.count; i++) sum += rollDie(expr.sides, rng)
    if (doubled && type.join(' ') === doubled) sum *= 2
    total += sum
    parts.push(`+${sum} ${type.join(' ')}`.trim())
  }
  return { total, note: parts.length ? ` (${parts.join(', ')})` : '' }
}

function cleanEffects(effects: CustomItemEffect[] | undefined): CustomItemEffect[] {
  return (effects ?? []).flatMap((e) => {
    const def = ITEM_EFFECTS.find((d) => d.kind === e.kind)
    if (!def) return []
    const dice = def.dice ? e.dice?.replace(/\s+/g, '') : undefined
    if (def.dice && !parseDice(dice ?? '')) return []
    return [
      {
        kind: e.kind,
        ...(dice ? { dice } : {}),
        ...(def.type ? { type: e.type || def.type } : {}),
        ...(def.condition ? { condition: e.condition || def.condition } : {}),
      },
    ]
  })
}

export function customItem(name: string, custom: CustomItem): InventoryItem | null {
  const label = name.trim().slice(0, 80)
  if (!label) return null
  if (custom.kind === 'weapon' && !parseDice(custom.dice ?? '')) return null
  const tag =
    custom.kind === 'weapon'
      ? 'Weapon'
      : custom.kind === 'armor'
        ? 'Armor'
        : custom.kind === 'shield'
          ? 'Shield'
          : custom.rarity
            ? 'Magic'
            : undefined
  const clean: CustomItem = { kind: custom.kind }
  if (custom.kind === 'weapon') {
    clean.dice = custom.dice?.replace(/\s+/g, '')
    clean.stat = custom.stat ?? 'STR'
    clean.melee = custom.melee ?? true
    if (custom.damageType?.trim()) clean.damageType = custom.damageType.trim()
    if (custom.props?.trim()) clean.props = custom.props.trim()
  }
  if ((custom.kind === 'armor' || custom.kind === 'shield') && custom.armor?.trim())
    clean.armor = custom.armor.trim()
  if (custom.rarity?.trim()) clean.rarity = custom.rarity.trim()
  const effects = cleanEffects(custom.effects).filter(
    (e) => custom.kind === 'weapon' || !ITEM_EFFECTS.find((d) => d.kind === e.kind)?.weapon,
  )
  if (effects.length) clean.effects = effects
  if (custom.desc?.trim()) clean.desc = custom.desc.trim().slice(0, 500)
  const initiative = itemBonus(custom.initiative)
  if (initiative) clean.initiative = initiative
  const damage = itemBonus(custom.damage)
  if (damage) clean.damage = damage
  const skillBonus = itemBonus(custom.skillBonus)
  if (custom.skill?.trim() && skillBonus) {
    clean.skill = custom.skill.trim()
    clean.skillBonus = skillBonus
  }
  return { name: label, qty: '1', ...(tag ? { tag } : {}), custom: clean }
}

/** What a custom item adds while equipped: "+2 Initiative, +1 weapon damage, +3 Stealth". */
export function itemBonusText(c: CustomItem | undefined): string {
  if (!c || !hasItemBonus(c)) return ''
  const damage = itemBonus(c.damage)
  const skill = itemBonus(c.skillBonus)
  return [
    c.initiative ? `${sign(itemBonus(c.initiative))} Initiative` : '',
    damage ? `${sign(damage)} ${c.kind === 'weapon' ? 'damage' : 'weapon damage'}` : '',
    c.skill && skill ? `${sign(skill)} ${c.skill}` : '',
  ]
    .filter(Boolean)
    .join(', ')
}

export function itemAttack(
  sheet: NimbleSheet,
  item: InventoryItem,
  level: number,
): NimbleAttack | null {
  const cls = classBySlug(sheet.classSlug)
  const meleeBonus = cls ? classMeleeDamage(cls, level) : 0
  const c = item.custom
  if (c?.kind !== 'weapon') return weaponAttack(item.name, sheet.stats, sheet.abilities, meleeBonus)
  const expr = parseDice(c.dice ?? '')
  if (!expr) return null
  const melee = c.melee ?? true
  const mod = sheet.stats[c.stat ?? 'STR'] + (melee ? meleeBonus : 0) + expr.mod
  const riders = (kind: CustomItemEffectKind) =>
    (c.effects ?? [])
      .filter((e) => e.kind === kind && e.dice)
      .map((e) => `${e.dice} ${e.type?.toLowerCase() ?? ''}`.trim())
  const onHit = riders('hit')
  const onCrit = riders('crit')
  return {
    name: item.name,
    props: [
      c.damageType,
      c.props,
      c.rarity ? `${c.rarity} magic` : '',
      ...(c.effects ?? []).map(itemEffectText),
    ]
      .filter(Boolean)
      .join(', '),
    dmg: mod ? `${expr.count}d${expr.sides}${sign(mod)}` : `${expr.count}d${expr.sides}`,
    melee,
    ...(onHit.length ? { onHit } : {}),
    ...(onCrit.length ? { onCrit } : {}),
  }
}

function shown(formula: string, stats: NimbleSheet['stats']): string {
  const value = armorValue(formula, stats)
  if (value === null) return formula
  return /[A-Z]/.test(formula) ? `${value} (${formula})` : `${value}`
}

export function itemStat(sheet: NimbleSheet, item: InventoryItem, level: number): string {
  if (isWeapon(item)) {
    const live = item.custom ? itemAttack(sheet, item, level) : null
    const attack =
      live ?? sheet.attacks.find((a) => a.name === item.name) ?? itemAttack(sheet, item, level)
    return attack?.dmg ?? ''
  }
  const book = armorByName(item.name)
  const magic = magicItemByName(item.name)
  const custom =
    item.custom?.kind === 'armor' || item.custom?.kind === 'shield' ? item.custom : null
  const formula = book?.armor ?? custom?.armor ?? magic?.armor ?? armorPiece(sheet, item)?.formula
  if (!formula) return ''
  const shield = book?.kind === 'Shield' || custom?.kind === 'shield' || magic?.kind === 'shield'
  if (shield) return `+${formula.replace(/^\+/, '')} Armor`
  const value = armorValue(formula, sheet.stats)
  return `Armor ${value ?? formula}`
}

/**
 * Puts on or takes off armor or a shield: one of each is worn at a time, and the
 * hero's Armor is worked out again from what they now wear.
 */
export function wearItem(sheet: NimbleSheet, item: InventoryItem, level: number): string {
  const piece = armorPiece(sheet, item)
  if (!piece) return equipBonusItem(sheet, item)
  // What the click means is decided first; then a sheet from before Equip, whose Armor
  // assumed its starting armor and shield are on, gets them marked worn.
  const on = !item.worn
  const at = sheet.inventory.indexOf(item)
  adoptStartingWorn(sheet)
  item = sheet.inventory[at] ?? item
  sheet.inventory = sheet.inventory.map((i) => {
    if (i === item) return { ...i, worn: on }
    const other = armorPiece(sheet, i)
    return on && i.worn && other?.shield === piece.shield ? { ...i, worn: false } : i
  })
  const armor = wornArmor(sheet, level)
  sheet.ac = armor.value
  syncWornPerks(sheet)
  const perks = wornPerks(sheet)
  const extra = [
    perks.speed ? `${sign(perks.speed)} Speed` : '',
    perks.initiative ? `${sign(perks.initiative)} Initiative` : '',
  ].filter(Boolean)
  const also = extra.length ? `, ${extra.join(', ')}` : ''
  const notes = armor.notes.length ? ` ${armor.notes.join(' ')}` : ''
  return `${on ? 'Wearing' : 'Took off'} ${item.name}: Armor ${armor.value} (${armor.parts.join(', ')})${also}.${notes}`
}

/**
 * Equips or takes off a custom item with a bonus that isn't armor, a shield or a weapon:
 * any number can be equipped, and Initiative follows (`syncWornPerks`).
 */
function equipBonusItem(sheet: NimbleSheet, item: InventoryItem): string {
  if (!hasItemBonus(item.custom) || item.custom?.kind === 'weapon') return ''
  const on = !item.worn
  const at = sheet.inventory.indexOf(item)
  adoptStartingWorn(sheet)
  const target = sheet.inventory[at] ?? item
  sheet.inventory = sheet.inventory.map((i) => (i === target ? { ...i, worn: on } : i))
  syncWornPerks(sheet)
  return `${on ? 'Equipped' : 'Took off'} ${item.name}: ${on ? '' : 'no more '}${itemBonusText(item.custom)}.`
}

/** Equips a weapon as an attack, or takes it off; its Initiative bonus follows. */
export function equipWeapon(sheet: NimbleSheet, item: InventoryItem, level: number): void {
  if (sheet.attacks.some((a) => a.name === item.name)) {
    sheet.attacks = sheet.attacks.filter((a) => a.name !== item.name)
  } else {
    const attack = itemAttack(sheet, item, level)
    if (!attack) return
    sheet.attacks = [...sheet.attacks, attack]
  }
  syncWornPerks(sheet)
}

function wearSlot(sheet: NimbleSheet, item: InventoryItem): string {
  const piece = armorPiece(sheet, item)
  if (piece) return piece.shield ? 'shield' : 'armor'
  return hasItemBonus(item.custom) && !isWeapon(item) ? 'charm' : ''
}

/**
 * Saves an edited custom item over its row: quantity, size and what is worn stay (unless
 * it no longer goes where it was worn); an equipped weapon's attack is rebuilt, and Armor
 * and Initiative follow the new values. The row is found even if Equip replaced it while
 * the builder was open; false when it is gone.
 */
export function editCustomItem(
  sheet: NimbleSheet,
  item: InventoryItem,
  next: InventoryItem,
  level: number,
): boolean {
  const same = sheet.inventory.indexOf(item)
  const at =
    same >= 0 ? same : sheet.inventory.findIndex((i) => !!i.custom && i.custom === item.custom)
  const current = sheet.inventory[at]
  if (!current) return false
  const attacking = sheet.attacks.some((a) => a.name === current.name)
  const row: InventoryItem = {
    ...current,
    name: next.name,
    custom: next.custom,
    ...(next.tag ? { tag: next.tag } : {}),
  }
  if (!next.tag) delete row.tag
  if (row.worn && wearSlot(sheet, row) !== wearSlot(sheet, current)) row.worn = false
  sheet.inventory = sheet.inventory.map((i, n) => (n === at ? row : i))
  if (attacking) {
    const attack = isWeapon(row) ? itemAttack(sheet, row, level) : null
    sheet.attacks = sheet.attacks.flatMap((a) =>
      a.name !== current.name ? [a] : attack ? [attack] : [],
    )
  }
  if (tracksWorn(sheet) && (current.worn || row.worn)) sheet.ac = wornArmor(sheet, level).value
  syncWornPerks(sheet)
  return true
}

/** Why a row can't be dropped: a class invention comes from the hero's class features. */
export function inventionLock(sheet: NimbleSheet, item: InventoryItem): string {
  const cls = classInvention(sheet, item)
  return cls ? `Class invention — comes from your ${cls} features` : ''
}

/**
 * Removes one inventory row and what came with it (see `itemsRemoved`). A class
 * invention stays: only losing the feature that made it takes it away.
 */
export function removeItem(sheet: NimbleSheet, item: InventoryItem, level: number): boolean {
  if (inventionLock(sheet, item)) return false
  sheet.inventory = sheet.inventory.filter((i) => i !== item)
  itemsRemoved(sheet, [item], level)
  return true
}

/** The Inventory panel's − and +: one fewer at 1 drops the row, but never a class invention's. */
export function adjustItem(sheet: NimbleSheet, item: InventoryItem, delta: number, level: number) {
  const next = (Number.parseInt(item.qty, 10) || 0) + delta
  if (next > 0) item.qty = String(next)
  else removeItem(sheet, item, level)
}

/**
 * After rows were deleted by hand (the Edit sheet's list): class inventions are put back
 * where they were, and the rest go as `itemsRemoved` says. Returns whether any came back.
 */
export function inventoryDeleted(
  sheet: NimbleSheet,
  before: InventoryItem[],
  level: number,
): boolean {
  const removed = before.filter((i) => !sheet.inventory.includes(i))
  const kept = removed.filter((i) => inventionLock(sheet, i))
  if (kept.length)
    sheet.inventory = before.filter((i) => sheet.inventory.includes(i) || kept.includes(i))
  const gone = removed.filter((i) => !kept.includes(i))
  if (gone.length) itemsRemoved(sheet, gone, level)
  return kept.length > 0
}

/**
 * After rows have left the inventory: an equipped weapon's attack goes with the last item
 * of its name, and Armor follows what is still worn when worn gear went.
 */
export function itemsRemoved(sheet: NimbleSheet, removed: InventoryItem[], level: number): void {
  const carried = new Set(sheet.inventory.map((i) => i.name))
  const gone = new Set(removed.map((i) => i.name).filter((name) => !carried.has(name)))
  if (gone.size) sheet.attacks = sheet.attacks.filter((a) => !gone.has(a.name))
  if (removed.some((i) => i.worn !== undefined)) sheet.wornTracked = true
  if (removed.some((i) => i.worn)) sheet.ac = wornArmor(sheet, level).value
  syncWornPerks(sheet)
}

export function isWeapon(item: InventoryItem): boolean {
  return item.custom ? item.custom.kind === 'weapon' : !!weaponByName(item.name)
}

export function itemSummary(sheet: NimbleSheet, item: InventoryItem, level: number): string {
  const c = item.custom
  const lines: string[] = []
  const attack =
    sheet.attacks.find((a) => a.name === item.name) ??
    (isWeapon(item) ? itemAttack(sheet, item, level) : null)
  if (attack) {
    lines.push(`${attack.melee ? 'Melee' : 'Ranged'} attack, 1 action: ${attack.dmg} damage`)
    if (attack.props) lines.push(attack.props)
  }
  const armor = armorByName(item.name)
  if (armor) {
    lines.push(
      armor.kind === 'Shield'
        ? `Shield: +${armor.armor.replace(/^\+/, '')} Armor`
        : `${armor.kind} armor: ${shown(armor.armor, sheet.stats)}`,
    )
    if (armor.str) lines.push(`Requires ${armor.str} STR`)
  }
  if (c?.kind === 'armor' && c.armor) lines.push(`Armor: ${shown(c.armor, sheet.stats)}`)
  if (c?.kind === 'shield' && c.armor) lines.push(`Shield: +${c.armor.replace(/^\+/, '')} Armor`)
  const magic = magicItemByName(item.name)
  if (magic) {
    lines.push(`${magic.rarity} magic item${magic.armor ? ` · ${magic.armor} Armor` : ''}`)
    lines.push(magic.desc)
    if (magic.kind === 'wand') lines.push(WAND_RULES)
  }
  if (item.name === SPELL_SCROLL) lines.push(SCROLL_RULES)
  if (c?.rarity && !attack) lines.push(`${c.rarity} magic item`)
  if (c?.effects?.length && !attack) lines.push(c.effects.map(itemEffectText).join('. '))
  const bonus = itemBonusText(c)
  if (bonus) lines.push(`While equipped: ${bonus}`)
  if (c?.desc) lines.push(c.desc)
  const gear = gearByName(item.name)
  if (gear) lines.push(gear.desc)
  const cost = weaponByName(item.name)?.cost ?? armor?.cost ?? gear?.cost
  if (cost && !c) lines.push(`Cost: ${cost}`)
  if (!lines.length) {
    const ability = sheet.abilities.find((a) => a.name === item.name)
    if (ability) lines.push(ability.desc)
  }
  return lines.join('\n')
}
