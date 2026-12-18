import { MAX_SKILL_BONUS, SKILL_USES } from '~/data/nimble/core'
import type { AnySheet, Dnd5eSheet, NimbleSheet, NimbleStat, Pf2eSheet } from '~/types/sheets'
import { showOutcome, sign } from '~/utils/dice'
import {
  d20Mode,
  rollTest,
  type D20Mode,
  saveRows,
  skillRows,
  type Dnd5eSkillRow,
  DND5E_SKILL_USES,
  testLines,
} from '~/utils/dnd5ePlay'
import { checkBreakdownLines, saveCheck, skillCheck } from '~/utils/nimblePlay'
import {
  type Pf2eFortune,
  type Pf2eStatContext,
  SAVE_ATTR,
  checkBreakdown,
  rollPf2eCheck,
  skillUses,
} from '~/utils/pf2ePlay'
import { statusStats } from '~/utils/nimbleConditions'

/** One save or skill the battle board can roll: a hero column tile or a Skills tile. */
export interface BoardCheck {
  key: string
  kind: 'save' | 'skill'
  name: string
  /** The bonus, signed ("+3"). */
  value: string
  /** The stat or ability it uses, with the save's mark ("WIL", "DEX · adv."). */
  sub: string
  mode: '' | 'adv' | 'dis'
  /** The value's breakdown, a line each, as the sheet's tooltip shows it. */
  breakdown: string[]
  /** What the skill is for. */
  help?: string
  /** Something (a condition, an effect) changes it from the sheet's value. */
  changed: boolean
}

const NIMBLE_STATS: NimbleStat[] = ['STR', 'DEX', 'INT', 'WIL']

/**
 * Saves and skill checks on the battle board (every system's hero editor), rolled with the
 * sheet's own rules (`saveCheck` / `skillCheck`, `rollTest`, `rollPf2eCheck`): the
 * result goes to the board's result bar and to party chat as an action row. Manual dice
 * players are told what to roll. Use inside the board's sheet editor.
 */
export function useBoardChecks() {
  const { draft, canEdit } = useSheet<AnySheet>()
  const result = useBattleResult()
  const announce = useAnnounce()
  const nimble = draft.value.system === 'nimble'
  const pf2e = draft.value.system === 'pf2e'
  const auth = useAuthStore()
  const situation = nimble ? useAttackSituation() : null

  function report(message: string) {
    if (!message) return
    result.set(message)
    announce(message)
  }

  // --- Nimble -------------------------------------------------------------------------
  const nimbleSheet = () => draft.value.sheet as NimbleSheet
  const frightened = () => !!situation?.value.includes('Frightened')
  const nimbleLines = (kind: BoardCheck['kind'], name: string) =>
    checkBreakdownLines(nimbleSheet(), kind, name, frightened())
  const nimbleChanged = (lines: string[]) => lines.some((l) => /^(Advantage|Disadvantage)/.test(l))
  function nimbleSaves(): BoardCheck[] {
    const s = nimbleSheet()
    return NIMBLE_STATS.map((k) => {
      const adv = s.saveAdv === k || statusStats(s).saveAdvantage.includes(k)
      const dis = s.saveDis === k
      const mode = adv && !dis ? 'adv' : dis && !adv ? 'dis' : ''
      const breakdown = nimbleLines('save', k)
      return {
        key: `save:${k}`,
        kind: 'save',
        name: k,
        value: sign(s.stats[k]),
        sub: k,
        mode,
        breakdown,
        changed: nimbleChanged(breakdown),
      }
    })
  }
  function nimbleSkills(): BoardCheck[] {
    const s = nimbleSheet()
    return s.skills.map((sk) => {
      const breakdown = nimbleLines('skill', sk.name)
      return {
        key: `skill:${sk.name}`,
        kind: 'skill',
        name: sk.name,
        value: sign(Math.min(MAX_SKILL_BONUS, s.stats[sk.stat] + sk.points)),
        sub: sk.stat,
        mode: '',
        breakdown,
        help: SKILL_USES[sk.name],
        changed: nimbleChanged(breakdown),
      }
    })
  }

  // --- 5e -----------------------------------------------------------------------------
  const fiveSheet = () => draft.value.sheet as Dnd5eSheet
  function fiveRow(r: Dnd5eSkillRow, kind: BoardCheck['kind']): BoardCheck {
    const m = d20Mode(r.test)
    const mode = m === 'adv' ? 'adv' : m === 'dis' ? 'dis' : ''
    return {
      key: `${kind}:${r.name}`,
      kind,
      name: r.name,
      value: sign(r.test.bonus),
      sub: `${r.ability}${mode === 'adv' ? ' · adv.' : mode === 'dis' ? ' · dis.' : ''}`,
      mode,
      breakdown: testLines(r.test),
      help: kind === 'skill' ? DND5E_SKILL_USES[r.name] : undefined,
      changed: !!r.test.adv.length || !!r.test.dis.length,
    }
  }
  const fiveRows = (kind: BoardCheck['kind']) =>
    kind === 'save'
      ? saveRows(fiveSheet(), draft.value.level)
      : skillRows(fiveSheet(), draft.value.level)

  // --- PF2e -----------------------------------------------------------------------------
  // Saves and Perception, then the skills, after conditions and effects (checkBreakdown), as
  // the sheet's Skills panel rolls them (Player Core pp. 400–401).
  const pfSheet = () => draft.value.sheet as Pf2eSheet
  const RANK = { U: 'untrained', T: 'trained', E: 'expert', M: 'master', L: 'legendary' }
  function pfSaves(): BoardCheck[] {
    const s = pfSheet()
    return s.saves
      .filter((x) => x.label !== 'Class DC')
      .map((x) => {
        const ctx: Pf2eStatContext =
          x.label === 'Perception'
            ? { kind: 'perception', attr: 'WIS' }
            : {
                kind: 'save',
                attr: SAVE_ATTR[x.label],
                save: x.label as 'Fortitude' | 'Reflex' | 'Will',
              }
        const b = checkBreakdown(s, { ...x, attr: ctx.attr }, ctx, draft.value.level)
        const short =
          x.label === 'Perception' ? 'Perc' : x.label.slice(0, x.label === 'Will' ? 4 : 3)
        return {
          key: `save:${x.label}`,
          kind: x.label === 'Perception' ? 'skill' : 'save',
          name: x.label,
          value: sign(b.value),
          sub: short,
          mode: '',
          breakdown: b.lines,
          help: skillUses(x.label),
          changed: b.value !== x.value,
        }
      })
  }
  function pfSkills(): BoardCheck[] {
    const s = pfSheet()
    return s.skills.map((x) => {
      const ctx: Pf2eStatContext = { kind: 'skill', attr: x.attr, skill: x.name }
      const b = checkBreakdown(s, x, ctx, draft.value.level)
      return {
        key: `skill:${x.name}`,
        kind: 'skill',
        name: x.name,
        value: sign(b.value),
        sub: `${x.attr} · ${RANK[x.rank]}`,
        mode: '',
        breakdown: b.lines,
        help: skillUses(x.name),
        changed: b.value !== x.value,
      }
    })
  }

  const saves = computed<BoardCheck[]>(() =>
    nimble ? nimbleSaves() : pf2e ? pfSaves() : fiveRows('save').map((r) => fiveRow(r, 'save')),
  )
  const skills = computed<BoardCheck[]>(() =>
    nimble ? nimbleSkills() : pf2e ? pfSkills() : fiveRows('skill').map((r) => fiveRow(r, 'skill')),
  )

  /** `odds`: the player's own Advantage / Disadvantage (−1 advantage, +2 2× disadvantage). */
  function roll(check: BoardCheck, odds = 0) {
    if (!canEdit.value) return
    if (nimble) {
      const s = nimbleSheet()
      const opts = { odds, frightened: frightened() }
      const out =
        check.kind === 'save'
          ? saveCheck(s, check.name as NimbleStat, opts)
          : skillCheck(s, check.name, opts)
      report(out.message)
      return
    }
    if (pf2e) {
      // The player's call is a fortune or misfortune effect (p. 400): one level, no stacking.
      const fortune: Pf2eFortune = odds < 0 ? 'fortune' : odds > 0 ? 'misfortune' : 'normal'
      const bonus = Number(check.value.replace('−', '-'))
      const s = pfSheet()
      if (auth.profile?.own_dice) {
        const how =
          fortune === 'normal'
            ? ''
            : ` twice and keep the ${fortune === 'fortune' ? 'higher' : 'lower'}`
        report(`${check.name}: roll a d20${how} ${check.value} yourself.`)
        return
      }
      report(rollPf2eCheck(s, check.name, bonus, { fortune }).line)
      return
    }
    const row = fiveRows(check.kind).find((r) => r.name === check.name)
    if (!row) return
    // 5e save rows are named "STR save" already.
    const label = row.name
    const s = fiveSheet()
    // 5e: the player's call joins the test's own reasons (they cancel, and don't stack).
    const chosen: D20Mode = odds < 0 ? 'adv' : odds > 0 ? 'dis' : 'normal'
    if (s.ownDice) {
      const m = d20Mode(row.test, chosen)
      const how = m === 'adv' ? ' with advantage' : m === 'dis' ? ' with disadvantage' : ''
      report(`${label}: roll a d20 ${sign(row.test.bonus)}${how} yourself.`)
      return
    }
    const out = rollTest(s, row.test, { mode: chosen })
    showOutcome({ label, total: out.failed ? null : out.total, detail: out.line })
    report(out.line)
  }

  return { saves, skills, roll }
}
