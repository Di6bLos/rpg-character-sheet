// Small pure helpers on Nimble class data and ability names, shared by utils/nimbleBuild.ts
// and utils/nimbleWornArmor.ts (which nimbleBuild imports, so they can't live in nimbleBuild).
import type { ClassDef } from '~/data/nimble/types'

/** An upgraded ability's name: "Sneak Attack (2)". */
export const UPGRADE = /^(.*) \((\d+)\)$/

/** True once the class table has granted a per-level flag (Swift Feet, Iron Defense (2)…). */
export function classFlagAt(
  cls: ClassDef,
  level: number,
  flag: 'initiativePerLevel' | 'meleeDamagePerLevel' | 'armorDoubled',
): boolean {
  for (let l = 1; l <= level; l++) if (cls.levels[l]?.[flag]) return true
  return false
}

/** Base name of an ability: "Sneak Attack (3)" is "Sneak Attack". */
export function abilityBaseName(name: string): string {
  return UPGRADE.exec(name)?.[1] ?? name
}

/** The last healing the hero's own effect did this turn (Conduit of Light can echo it). */
export const HEALED_KEY = 'Conduit~heal@turn'
/** Powerful Healer: the next healing roll heals its max instead. */
export const MAX_HEAL_KEY = 'Powerful Healer~next@turn'

/** Notes healing the hero's effect did, for Conduit of Light. */
export function noteHealing(
  sheet: { uses: Record<string, { used: number; max?: number }> },
  amount: number,
): void {
  if (amount > 0) sheet.uses[HEALED_KEY] = { used: amount }
}

/** Takes Powerful Healer's armed max: true once, then it's spent. */
export function takeMaxHeal(sheet: {
  uses: Record<string, { used: number; max?: number }>
}): boolean {
  if (!sheet.uses[MAX_HEAL_KEY]?.used) return false
  sheet.uses[MAX_HEAL_KEY] = { used: 0 }
  return true
}

/**
 * A spell an ability lets the hero cast for free right now, no actions and no mana, up to a tier
 * (`max`): Archdruid as a Beastshift form starts or ends (tier 4, Heroes p. 63), Stormborn (2)
 * as Beastshift ends and Raging Tempest after a tiered spell's crit (a cantrip, pp. 63–64).
 * Kept in `sheet.uses` as "Free cast:<ability>~ready@turn", so it lapses with the turn.
 */
export const FREE_CAST = /^Free cast:(.+)~ready@turn$/

export function armFreeCast(
  sheet: { uses: Record<string, { used: number; max?: number }> },
  ability: string,
  max: number,
): void {
  sheet.uses[`Free cast:${ability}~ready@turn`] = { used: 1, max }
}

/** The free casts ready now, lowest tier cap first: `{ ability, max, key }`. */
export function freeCasts(sheet: {
  uses: Record<string, { used: number; max?: number }>
}): { ability: string; max: number; key: string }[] {
  return Object.entries(sheet.uses)
    .flatMap(([key, u]) => {
      const ability = FREE_CAST.exec(key)?.[1]
      return ability && u.used ? [{ ability, max: u.max ?? 0, key }] : []
    })
    .sort((a, b) => a.max - b.max)
}
