import { MAX_SKILL_BONUS } from '~/data/nimble/core'
import type { AnySheet, Dnd5eSheet, NimbleSheet, NimbleStat } from '~/types/sheets'
import { showOutcome, sign } from '~/utils/dice'
import {
  d20Mode,
  rollTest,
  type D20Mode,
  saveRows,
  skillRows,
  type Dnd5eSkillRow,
} from '~/utils/dnd5ePlay'
import { saveCheck, skillCheck } from '~/utils/nimblePlay'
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
}

const NIMBLE_STATS: NimbleStat[] = ['STR', 'DEX', 'INT', 'WIL']

/**
 * Saves and skill checks on the battle board (Nimble and 5e, the systems with the hero
 * editor), rolled with the sheet's own rules (`saveCheck` / `skillCheck`, `rollTest`): the
 * result goes to the board's result bar and to party chat as an action row. Manual dice
 * players are told what to roll. Use inside the board's sheet editor.
 */
export function useBoardChecks() {
  const { draft, canEdit } = useSheet<AnySheet>()
  const result = useBattleResult()
  const announce = useAnnounce()
  const nimble = draft.value.system === 'nimble'
  const situation = nimble ? useAttackSituation() : null

  function report(message: string) {
    if (!message) return
    result.set(message)
    announce(message)
  }

  // --- Nimble -------------------------------------------------------------------------
  const nimbleSheet = () => draft.value.sheet as NimbleSheet
  function nimbleSaves(): BoardCheck[] {
    const s = nimbleSheet()
    return NIMBLE_STATS.map((k) => {
      const adv = s.saveAdv === k || statusStats(s).saveAdvantage.includes(k)
      const dis = s.saveDis === k
      const mode = adv && !dis ? 'adv' : dis && !adv ? 'dis' : ''
      return { key: `save:${k}`, kind: 'save', name: k, value: sign(s.stats[k]), sub: k, mode }
    })
  }
  function nimbleSkills(): BoardCheck[] {
    const s = nimbleSheet()
    return s.skills.map((sk) => ({
      key: `skill:${sk.name}`,
      kind: 'skill',
      name: sk.name,
      value: sign(Math.min(MAX_SKILL_BONUS, s.stats[sk.stat] + sk.points)),
      sub: sk.stat,
      mode: '',
    }))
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
    }
  }
  const fiveRows = (kind: BoardCheck['kind']) =>
    kind === 'save'
      ? saveRows(fiveSheet(), draft.value.level)
      : skillRows(fiveSheet(), draft.value.level)

  const saves = computed<BoardCheck[]>(() =>
    nimble ? nimbleSaves() : fiveRows('save').map((r) => fiveRow(r, 'save')),
  )
  const skills = computed<BoardCheck[]>(() =>
    nimble ? nimbleSkills() : fiveRows('skill').map((r) => fiveRow(r, 'skill')),
  )

  /** `odds`: the player's own Advantage / Disadvantage (−1 advantage, +2 2× disadvantage). */
  function roll(check: BoardCheck, odds = 0) {
    if (!canEdit.value) return
    if (nimble) {
      const s = nimbleSheet()
      const opts = { odds, frightened: !!situation?.value.includes('Frightened') }
      const out =
        check.kind === 'save'
          ? saveCheck(s, check.name as NimbleStat, opts)
          : skillCheck(s, check.name, opts)
      report(out.message)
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
