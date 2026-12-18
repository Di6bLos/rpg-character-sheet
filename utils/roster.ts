import type { GameSystem, RosterEntry } from '~/types'
import type { Pf2eSheet } from '~/types/sheets'
import { heroArmor } from '~/utils/nimbleConditions'
import { PF2E_CONDITION_DEFS, acFromParts, deathAt, isDead } from '~/utils/pf2ePlay'
import { defaultSheet } from '~/utils/sheetDefaults'

export interface AuthorLabel {
  /** The character's name, or the player's name when they have no character. */
  primary: string
  /** The player's display name, shown smaller beneath; null when it would repeat `primary`. */
  secondary: string | null
}

/**
 * How a campaign member is named next to what they wrote: their character first, with the
 * player's display name beneath. `fallbackName` covers members missing from the roster
 * (they left the campaign) when the row carries its own profile name.
 */
export function authorLabel(
  roster: readonly RosterEntry[],
  userId: string,
  fallbackName?: string | null,
): AuthorLabel {
  const entry = roster.find((r) => r.user_id === userId)
  const player = entry?.display_name ?? fallbackName ?? null
  const character = entry?.character_name?.trim() || null
  if (character)
    return { primary: character, secondary: player && player !== character ? player : null }
  return { primary: player ?? 'Former member', secondary: null }
}

type HeroSummary = NonNullable<RosterEntry['summary']>

/** A hero is down at 0 HP or less, once they have a max HP to be down from. */
export function heroDown(hp: number | undefined, hpMax: number | undefined): boolean {
  return (hpMax ?? 0) > 0 && hp !== undefined && hp <= 0
}

/** PF2e's Dying value, when the hero is dying (the sheet keeps 0 otherwise). */
function pf2eDying(s: HeroSummary | null | undefined): number {
  return typeof s?.dying === 'number' && s.dying > 0 ? s.dying : 0
}

/**
 * The summary's PF2e numbers on a sheet, for the sheet engine's own death rules: Dying,
 * Doomed and the feats (Diehard), by `featNames` or, for a live sheet, its `feats`.
 */
function pf2eSheetOf(s: (HeroSummary & { feats?: unknown }) | null | undefined): Pf2eSheet {
  const feats = Array.isArray(s?.feats) ? (s.feats as { name?: unknown }[]) : []
  const names = s?.featNames ?? feats.map((f) => (typeof f?.name === 'string' ? f.name : ''))
  return {
    ...defaultSheet('pf2e'),
    dying: pf2eDying(s),
    doomed: typeof s?.doomed === 'number' && s.doomed > 0 ? s.doomed : 0,
    feats: names.map((name) => ({ type: '', level: '', action: '', name, desc: '' })),
  }
}

/** The Dying value at which a PF2e hero dies, as the sheet has it: 4 (5 with Diehard), less Doomed. */
export function pf2eDeathAt(s: HeroSummary | null | undefined): number {
  return deathAt(pf2eSheetOf(s))
}

/**
 * A 5e / PF2e hero who is dead: three failed death saves or Exhaustion 6 (5e, as `isDead` in
 * utils/dnd5ePlay.ts) or, PF2e, Dying at the sheet engine's death value (4, 5 with Diehard,
 * less Doomed).
 */
export function heroDead(s: HeroSummary | null | undefined): boolean {
  if (isDead(pf2eSheetOf(s))) return true
  if ((s?.exhaustion ?? 0) >= 6) return true
  if (pf2eDying(s)) return false
  return (s?.deathSaves?.failures ?? 0) >= 3
}

/**
 * A dead hero in any system: Nimble's Wounds at max (`nimble`), else `heroDead` (5e death
 * saves, PF2e Dying). The initiative strip greys them out and Next turn passes over them.
 */
export function heroGone(s: HeroSummary | null | undefined, nimble: boolean): boolean {
  if (!s) return false
  if (!nimble) return heroDead(s)
  const max = s.woundsMax ?? 0
  return max > 0 && (s.wounds ?? 0) >= max
}

/** A 5e hero stabilised by three successful death saves (and not dead). */
export function heroStable(s: HeroSummary | null | undefined): boolean {
  return !pf2eDying(s) && !heroDead(s) && (s?.deathSaves?.successes ?? 0) >= 3
}

/** A downed 5e / PF2e hero's short status: "Dying 2" (PF2e), "Dead" or "Down". */
export function downStatus(s: HeroSummary | null | undefined): string {
  if (heroDead(s)) return 'Dead'
  const dying = pf2eDying(s)
  return dying ? `Dying ${dying}` : 'Down'
}

/**
 * A downed 5e hero's death saves: "1 saved · 2 failed" (shown after "Down"), "Stable" at three
 * successes, or worded for an aria-label with `spoken`; empty when the sheet has none, the
 * hero is dead, or PF2e's Dying value says it instead.
 */
export function deathSavesLine(s: HeroSummary | null | undefined, spoken = false): string {
  const ds = s?.deathSaves
  if (!ds || pf2eDying(s) || heroDead(s)) return ''
  if (heroStable(s)) return 'Stable'
  if (!spoken) return `${ds.successes} saved · ${ds.failures} failed`
  const won = `${ds.successes} ${ds.successes === 1 ? 'success' : 'successes'}`
  const lost = `${ds.failures} ${ds.failures === 1 ? 'failure' : 'failures'}`
  return `Death saves ${won}, ${lost}`
}

/**
 * What a downed 5e / PF2e hero is rolling: "1 saved · 2 failed" or "Stable" (5e), "Dying 2"
 * (PF2e); empty when the hero is dead or the sheet has neither.
 */
export function dyingLine(s: HeroSummary | null | undefined, spoken = false): string {
  if (heroDead(s)) return ''
  return pf2eDying(s) ? downStatus(s) : deathSavesLine(s, spoken)
}

export type HpTone = '' | 'accent' | 'danger'

/**
 * Class sigils (components/nimble/Sigil.vue) are drawn for Nimble's classes, so only a Nimble
 * hero keeps its `classSlug` for the avatar; a PF2e Commander would otherwise get Nimble's.
 */
export function sigilSlugs(rows: RosterEntry[]) {
  for (const r of rows) if (r.character_system !== 'nimble' && r.summary) delete r.summary.classSlug
}

/** A sheet's class slug for its avatar's sigil: Nimble heroes only (see `sigilSlugs`). */
export function nimbleSigil(
  system: GameSystem | null | undefined,
  classSlug: string | null | undefined,
): string | null {
  return system === 'nimble' && classSlug ? classSlug : null
}

/**
 * Every HP bar's band, on every system: secondary (teal) above half, accent (amber) at
 * half or less, danger (red) at 0. `.meter--accent` / `.meter--danger`, or `hpClass` with
 * a fill that reads `var(--hp-fill)`.
 */
export function hpTone(hp: number, hpMax: number): HpTone {
  if (hpMax <= 0) return ''
  if (hp <= 0) return 'danger'
  return hp * 2 <= hpMax ? 'accent' : ''
}

/** `hpTone` as a class (`hp--accent`, `hp--danger` in main.scss set `--hp-fill`); '' above half. */
export function hpClass(hp: number, hpMax: number): string {
  const tone = hpTone(hp, hpMax)
  return tone ? `hp--${tone}` : ''
}

const PF2E_VALUED = new Set(PF2E_CONDITION_DEFS.filter((d) => d.valued).map((d) => d.name))

/**
 * Conditions as the board lists them: PF2e's valued ones with their value ("Frightened 2",
 * 1 when the sheet has none), 5e's Exhaustion with its level when known, the rest by name.
 */
export function conditionLabels(
  conditions: readonly string[],
  system: GameSystem | null | undefined,
  values?: Record<string, number> | null,
): string[] {
  if (system === 'dnd5e')
    return conditions.map((n) =>
      n === 'Exhaustion' && values?.Exhaustion ? `Exhaustion ${values.Exhaustion}` : n,
    )
  if (system !== 'pf2e') return [...conditions]
  return conditions.map((n) => (PF2E_VALUED.has(n) ? `${n} ${Math.max(1, values?.[n] ?? 1)}` : n))
}

/**
 * A seated hero's AC or Armor on the board from the roster: PF2e's AC now (the sheet's saved AC
 * parts with the conditions and a raised shield, `acFromParts`), Nimble's Armor with its
 * statuses, 5e's AC now (the roster reads the sheet's `currentAc`).
 */
export function rosterAc(entry: RosterEntry | null | undefined): number | undefined {
  const s = entry?.summary
  if (entry?.character_system === 'pf2e') return s?.acNow ?? acFromParts(s ?? {})
  if (entry?.character_system === 'dnd5e') return s?.ac
  return heroArmor(s?.ac, s?.conditions, entry?.character_level, s?.allyEffects)
}
