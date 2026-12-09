import type { Pf2eSheet } from '~/types/sheets'
import { rollCheck, showOutcome, sign, typedCheck } from '~/utils/dice'
import { defensesOf } from '~/utils/pf2eDamage'
import { baseDeathAt, speedNow } from '~/utils/pf2eEffects'
import { PF2E_RANK_NAME } from '~/utils/heroCardStats'
import { timePasses } from '~/utils/pf2eActions'
import {
  acNow,
  adjusted,
  deathAt,
  degreeOf,
  heal,
  heroicRecovery,
  hpMaxNow,
  initiativeCheck,
  isDead,
  nightsRest,
  recoveryCheck,
  recoveryDc,
  resurrect,
  shieldBlockProblem,
  shieldBroken,
  takeDamage,
} from '~/utils/pf2ePlay'
import { dailyPreparations } from '~/utils/pf2eSpells'
import { hpTone as toneFor } from '~/utils/roster'
import type { HpTakes } from '~/utils/hpPreview'

/**
 * The PF2e Vitals for the hero in the current sheet editor (Player Core pp. 406–412): HP with
 * Crit and Shield Block for the next damage, temp HP, AC with the raised shield, Dying (to
 * death, doomed bringing it sooner), Wounded, Doomed and Hero Points with the recovery check
 * and Heroic Recovery, the Speed / Initiative / Class DC tiles, typed damage and healing, Time
 * passes and Rest for the night. Shared by the sheet's Vitals panel and the battle board's hero
 * column; results show under `vit:`.
 */
export function usePf2eVitals() {
  const { draft, canEdit, say } = useSheet<Pf2eSheet>()
  const { claim, resultIn } = useResultOwner()
  const sheet = computed(() => draft.value.sheet)
  const level = computed(() => draft.value.level)

  const dead = computed(() => isDead(sheet.value))
  const dying = computed(() => sheet.value.dying > 0 && !dead.value)
  // Drained takes level × its value off max HP (Player Core p. 443).
  const maxHp = computed(() => hpMaxNow(sheet.value, level.value))
  const hpTone = computed(() => toneFor(sheet.value.hp, maxHp.value))

  /** The next damage is from a critical hit, or blocked by the raised shield; both reset after it. */
  const crit = ref(false)
  const block = ref(false)
  const shieldUp = computed(() => !!sheet.value.shield.name.trim() && sheet.value.shield.raised)
  const blockProblem = computed(() => shieldBlockProblem(sheet.value, []))
  watch(blockProblem, (why) => why && (block.value = false))

  /** Shield Block on the bar's preview: the shield takes its Hardness off the hit (p. 262). */
  const takes = computed<HpTakes | undefined>(() => {
    if (!block.value || blockProblem.value) return undefined
    const hardness = sheet.value.shield.hardness
    return (d: number) => {
      const taken = Math.max(0, d - hardness)
      return { taken, note: `Shield Block: you take ${taken}` }
    }
  })

  const hpState = computed(() => {
    const s = sheet.value
    if (dead.value) return 'Dead'
    if (s.hp === 0) return `Unconscious · dying ${s.dying}`
    return `At 0 HP: dying ${1 + s.wounded}`
  })

  function hurt(
    amount: number,
    extra: { type?: string; spell?: boolean; tradition?: string } = {},
  ) {
    if (!canEdit.value || amount <= 0) return
    const line = takeDamage(sheet.value, amount, {
      crit: crit.value,
      shieldBlock: block.value && !blockProblem.value,
      ...extra,
    })
    crit.value = false
    block.value = false
    claim('vit:hp', () => say(line))
  }

  function mend(amount: number) {
    if (!canEdit.value || amount <= 0) return
    const line = heal(sheet.value, amount)
    claim('vit:hp', () => say(line))
  }

  function changeHp(delta: number) {
    if (delta < 0) hurt(-delta)
    else mend(delta)
  }

  /** The +1 step only speaks when it changes more than HP (waking up from 0). */
  function healOne() {
    if (!canEdit.value) return
    const dyingBefore = sheet.value.dying
    const line = heal(sheet.value, 1)
    if (sheet.value.dying !== dyingBefore) claim('vit:hp', () => say(line))
  }

  function adjustTemp(delta: number) {
    if (canEdit.value) sheet.value.tempHp = Math.max(0, sheet.value.tempHp + delta)
  }

  const ac = computed(() => acNow(sheet.value))
  const acTitle = computed(() =>
    [
      `AC ${sheet.value.ac} on the sheet: 10 + DEX up to the armor's cap + proficiency (${PF2E_RANK_NAME[sheet.value.acRank]}) + armor`,
      ...(ac.value.changed ? ac.value.note.split(', ') : []),
    ].join('\n'),
  )
  const hasShield = computed(() => sheet.value.shield.name.trim() !== '')
  const broken = computed(() => shieldBroken(sheet.value))
  const shieldPct = computed(() => {
    const { hp, hpMax } = sheet.value.shield
    return hpMax > 0 ? Math.round((hp / hpMax) * 100) : 0
  })

  function toggleShield() {
    if (canEdit.value && !broken.value) sheet.value.shield.raised = !sheet.value.shield.raised
  }

  // Dying to death (4, 5 with Diehard, p. 254), the last `doomed` pips taken by doomed (p. 443).
  const dyingMax = computed(() => baseDeathAt(sheet.value))
  const death = computed(() => deathAt(sheet.value))
  const TRACK_MAX = 4

  function setTrack(key: 'dying' | 'wounded' | 'doomed', n: number) {
    if (!canEdit.value) return
    const now = sheet.value[key] ?? 0
    sheet.value[key] = now === n ? n - 1 : n
  }

  function setHero(n: number) {
    if (!canEdit.value) return
    sheet.value.heroPoints = sheet.value.heroPoints === n ? n - 1 : n
  }

  /**
   * The recovery check is a flat check (p. 411): the tray shows the die and its degree. With
   * Manual dice it asks for the d20 first.
   */
  const auth = useAuthStore()
  const typingRecovery = ref(false)
  function recover(values?: number[]) {
    if (!canEdit.value) return
    if (auth.profile?.own_dice && !values?.length) {
      typingRecovery.value = true
      return
    }
    typingRecovery.value = false
    claim('vit:hp', () => {
      const dc = recoveryDc(sheet.value)
      const r = values?.[0] !== undefined ? typedCheck(values[0], 0) : rollCheck(0)
      const line = recoveryCheck(sheet.value, r.d20)
      showOutcome({
        label: 'Recovery check',
        total: r.d20,
        detail: line,
        degree: degreeOf(r.d20, r.d20, dc),
      })
      say(line)
    })
  }

  function heroic() {
    if (canEdit.value) claim('vit:hp', () => say(heroicRecovery(sheet.value)))
  }

  function revive() {
    if (canEdit.value) claim('vit:hp', () => say(resurrect(sheet.value)))
  }

  const speed = computed(() => speedNow(sheet.value, level.value))
  const initiative = computed(() => initiativeCheck(sheet.value))
  const classDc = computed(() => {
    const row = sheet.value.saves.find((x) => x.label === 'Class DC')
    return row
      ? adjusted(sheet.value, row.value, { kind: 'classDc', attr: sheet.value.keyAttr })
      : null
  })
  const tiles = computed(() => [
    {
      label: 'Speed',
      value: speed.value.text,
      sub: speed.value.note || 'feet',
      changed: speed.value.changed,
      why: [
        `${sheet.value.speed} on the sheet`,
        ...(speed.value.note ? speed.value.note.split(', ') : []),
      ].join('\n'),
    },
    {
      label: 'Initiative',
      value: sign(initiative.value.value),
      sub: initiative.value.note || 'Perception',
      changed: initiative.value.changed,
      why: [
        'Perception, rolled for initiative (Player Core p. 436)',
        ...(initiative.value.note ? initiative.value.note.split(', ') : []),
      ].join('\n'),
    },
    {
      label: 'Class DC',
      value: classDc.value ? String(classDc.value.value) : '—',
      sub: classDc.value?.note || '10 + key + prof.',
      changed: !!classDc.value?.changed,
      why: [
        '10 + your key attribute + proficiency (Player Core p. 27)',
        ...(classDc.value?.note ? classDc.value.note.split(', ') : []),
      ].join('\n'),
    },
  ])

  // Typed damage and healing: the type meets immunities, weaknesses and resistances (p. 408).
  const amount = ref<number | null>(null)
  const dmgType = ref('')
  const fromSpell = ref(false)
  const tradition = ref('')
  const defenses = computed(() => defensesOf(sheet.value, level.value))
  const spellMatters = computed(() => defenses.value.resistances.some((r) => /spell/i.test(r.type)))
  const traditionMatters = computed(() =>
    defenses.value.resistances.some((r) =>
      /\b(?:arcane|divine|occult|primal) spells?\b/i.test(r.type),
    ),
  )

  function typedHurt() {
    if (!amount.value) return
    hurt(amount.value, {
      type: dmgType.value,
      spell: fromSpell.value,
      ...(fromSpell.value && tradition.value ? { tradition: tradition.value } : {}),
    })
    amount.value = null
    fromSpell.value = false
  }

  function typedHeal() {
    if (!amount.value || dead.value) return
    mend(amount.value)
    amount.value = null
  }

  function rest(period: 'minute' | '10min' | 'hour') {
    if (canEdit.value) claim('vit:rest', () => say(timePasses(sheet.value, period)))
  }

  // No night's rest during an encounter (the GM's, away too, or the hero's own).
  const { restBlocked } = useEncounterSeat()
  const restOpen = ref(false)
  function confirmRest() {
    restOpen.value = false
    if (!canEdit.value || restBlocked.value) return
    claim('vit:rest', () =>
      say(`${nightsRest(sheet.value, level.value)} ${dailyPreparations(sheet.value)}`),
    )
  }

  return {
    canEdit,
    sheet,
    level,
    claim,
    resultIn,
    dead,
    dying,
    maxHp,
    hpTone,
    crit,
    block,
    shieldUp,
    blockProblem,
    takes,
    hpState,
    hurt,
    mend,
    changeHp,
    healOne,
    adjustTemp,
    ac,
    acTitle,
    hasShield,
    broken,
    shieldPct,
    toggleShield,
    dyingMax,
    death,
    TRACK_MAX,
    setTrack,
    setHero,
    typingRecovery,
    recover,
    heroic,
    revive,
    tiles,
    amount,
    dmgType,
    fromSpell,
    tradition,
    spellMatters,
    traditionMatters,
    typedHurt,
    typedHeal,
    rest,
    restBlocked,
    restOpen,
    confirmRest,
  }
}
