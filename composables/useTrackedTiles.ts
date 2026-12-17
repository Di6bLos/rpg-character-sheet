// The battle board's tiles for abilities that trigger off what the hero did or what happened to
// them, rather than being spent from a counter: moving (Thunderous Steps, Eager for Battle),
// landing (Into the Fray), a hit on its way in (Autoshields). Each reads the state
// utils/nimbleTracked.ts keeps and says why it can't be used yet.
import type { NimbleSheet } from '~/types/sheets'
import type { BattleTile } from '~/composables/useBattleActions'
import { abilityCounters, actionsLeft, SNEAK_LANDED } from '~/utils/nimblePlay'
import {
  EXPLOIT_CONTEST,
  FRAY_LANDED,
  armAutoshields,
  autoshieldsWhy,
  eagerMove,
  eagerMoveWhy,
  drinkPotion,
  moveAction,
  potionDice,
  potions,
  nimbleSpeed,
  shieldWall,
  spacesMoved,
  stompThunderously,
  thunderousSteps,
} from '~/utils/nimbleTracked'

const BASE = { tier: null, actions: 0, mana: 0, dice: '', school: null } as const

/** Limited-use abilities whose tile here replaces their plain counter tile. */
export const TRACKED_COUNTERS = new Set(['Cunning Strike'])

export function useTrackedTiles(
  onResult: (message: string) => void,
  nimble: ReturnType<typeof useNimbleActions>,
) {
  const { draft, canEdit } = useSheet<NimbleSheet>()
  const sheet = computed(() => draft.value.sheet)
  const prepaid = useState(`nimble-prepaid-${draft.value.id}`, () => 0)
  const waiting = computed(() => sheet.value.inEncounter && !sheet.value.turnActive)
  const target = useAttackTarget()
  const counter = (name: string) =>
    abilityCounters(sheet.value, draft.value.level).find(
      (e) => e.ability.name === name || e.ability.name.startsWith(`${name} (`),
    )?.counters[0]
  const desc = (name: string) =>
    sheet.value.abilities.find((a) => a.name === name || a.name.startsWith(`${name} (`))?.desc ?? ''
  const run = (name: string, fn: () => string) => () => {
    if (canEdit.value) onResult(fn().replace(/^(?![A-Z][^:]*:)/, `${name}: `))
  }

  return computed<BattleTile[]>(() => {
    const s = sheet.value
    const out: BattleTile[] = []
    const tile = (t: Partial<BattleTile> & Pick<BattleTile, 'key' | 'name' | 'use'>) =>
      out.push({
        ...BASE,
        kind: 'ability',
        group: 'support',
        detail: '',
        desc: desc(t.name),
        offTurn: false,
        unavailable: '',
        ...t,
      })

    tile({
      key: 'tracked:move',
      name: 'Move',
      actions: 1,
      detail: `Up to ${nimbleSpeed(s)} spaces · moved ${spacesMoved(s)}`,
      desc: 'Move up to your speed (Core p. 12). Spaces moved this turn feed abilities that need movement.',
      unavailable: waiting.value ? 'Not your turn' : '',
      use: run('Move', () => moveAction(s)),
    })

    const steps = thunderousSteps(s)
    if (steps)
      tile({
        key: 'tracked:thunderous-steps',
        name: 'Thunderous Steps',
        detail: `After ${steps.need}+ spaces while Raging · ${s.stats.STR} bludgeoning`,
        unavailable: steps.why,
        use: run('Thunderous Steps', () => stompThunderously(s)),
      })

    const eager = eagerMoveWhy(s)
    if (eager !== null)
      tile({
        key: 'tracked:eager',
        name: 'Eager for Battle',
        detail: `Free move ${2 * s.stats.DEX} · first turn`,
        unavailable: eager,
        use: run('Eager for Battle', () => eagerMove(s)),
      })

    if (s.uses[FRAY_LANDED]?.used)
      tile({
        key: 'tracked:fray-attack',
        name: 'Into the Fray: free attack',
        group: 'attack',
        detail: 'Landed beside 2+ enemies',
        desc: desc('Into the Fray'),
        use: run('Into the Fray', () => {
          s.uses[FRAY_LANDED] = { used: 0 }
          prepaid.value += 1
          return 'Into the Fray: your next attack roll is free.'
        }),
      })

    const cunning = counter('Cunning Strike')
    if (cunning) {
      const landed = s.uses[SNEAK_LANDED]
      const rolled = landed?.used ?? 0
      const max = landed?.max ?? 0
      const dc = 10 + s.stats.INT
      tile({
        key: 'tracked:cunning-strike',
        name: 'Cunning Strike',
        detail: `${cunning.max - cunning.used}/${cunning.max} per encounter · STR save DC ${dc}`,
        pool: { label: 'Cunning Strike', left: cunning.max - cunning.used, max: cunning.max },
        unavailable:
          cunning.used >= cunning.max
            ? 'Used this encounter'
            : rolled
              ? ''
              : 'Land a Sneak Attack first',
        choices: [
          {
            key: 'failed',
            label: `Failed the save: max Sneak Attack (+${Math.max(0, max - rolled)})`,
            unavailable: '',
            use: run('Cunning Strike', () => {
              s.uses[cunning.id] = { ...s.uses[cunning.id], used: cunning.used + 1 }
              s.uses[SNEAK_LANDED] = { used: 0 }
              return `Cunning Strike: the target failed its DC ${dc} STR save; your Sneak Attack deals its max ${max}: +${max - rolled} damage.`
            }),
          },
          {
            key: 'saved',
            label: 'Saved: the use comes back',
            unavailable: '',
            use: run('Cunning Strike', () => {
              s.uses[SNEAK_LANDED] = { used: 0 }
              return `Cunning Strike: the target saved; no use spent.`
            }),
          },
        ],
        use: () => {},
      })
    }

    if (s.uses[EXPLOIT_CONTEST]?.used)
      tile({
        key: 'tracked:exploit',
        name: 'Exploit Weakness: contest',
        desc: desc('Exploit Weakness'),
        detail: 'Contested INT check',
        offTurn: true,
        choices: [
          {
            key: 'won',
            label: 'Won: Vicious Opportunist works on it',
            unavailable: '',
            use: run('Exploit Weakness', () => {
              s.uses[EXPLOIT_CONTEST] = { used: 0 }
              target.value = { ...target.value, exploited: true }
              return 'Exploit Weakness: you won; Vicious Opportunist works on this target as if it were Distracted (Target row: Exploited).'
            }),
          },
          {
            key: 'lost',
            label: 'Lost',
            unavailable: '',
            use: run('Exploit Weakness', () => {
              s.uses[EXPLOIT_CONTEST] = { used: 0 }
              return 'Exploit Weakness: the target won the contest.'
            }),
          },
        ],
        use: () => {},
      })

    for (const p of potions(s))
      tile({
        key: `tracked:potion:${p.name}`,
        name: p.name,
        actions: 1,
        dice: potionDice(s, p.dice),
        detail: `${p.qty} carried · drink or give`,
        desc: `1 action to drink or give to an adjacent willing creature: heal ${potionDice(s, p.dice)} HP.`,
        pool: { label: p.name, left: p.qty, max: p.qty },
        unavailable: waiting.value
          ? 'Not your turn'
          : s.inEncounter && actionsLeft(s) < 1
            ? 'No actions left'
            : '',
        choices: [
          {
            key: 'self',
            label: 'Drink it',
            unavailable: '',
            use: run(p.name, () => drinkPotion(s, p.name, true)),
          },
          {
            key: 'ally',
            label: 'Give it to an ally',
            unavailable: '',
            use: run(p.name, () => drinkPotion(s, p.name, false)),
          },
        ],
        use: () => {},
      })

    const wall = shieldWall(s)
    if (wall)
      tile({
        key: 'tracked:shield-wall',
        name: 'Shield Wall',
        offTurn: true,
        detail: wall.shield
          ? `Allies within 2: ${wall.shield} (${wall.armor} armor)`
          : 'Equip a shield',
        unavailable: wall.shield ? '' : 'Equip a shield',
        use: run(
          'Shield Wall',
          () =>
            `Shield Wall: allies within 2 spaces gain ALL the benefits of your ${wall.shield} (${wall.armor} armor).`,
        ),
      })

    if (
      s.abilities.some((a) =>
        /\bmake a ranged opportunity attack against the same target\b/.test(a.desc),
      )
    )
      tile({
        key: 'tracked:no-escape',
        name: 'No Escape',
        kind: 'reaction',
        group: 'react',
        actions: 1,
        offTurn: true,
        detail: 'An ally made an opportunity attack · ranged',
        unavailable: actionsLeft(s) < 1 && s.inEncounter ? 'No actions left' : '',
        use: () => {
          if (canEdit.value) nimble.noEscape()
        },
      })

    const shields = autoshieldsWhy(s)
    if (shields !== null)
      tile({
        key: 'tracked:autoshields',
        name: 'Autoshields',
        kind: 'reaction',
        group: 'react',
        offTurn: true,
        detail: `1/round · −${Math.max(0, s.stats.INT)} on the next hit`,
        desc: 'Manaforged Plate: (1/round) reduce the damage of an attack by INT for free.',
        unavailable: shields,
        use: run('Autoshields', () => armAutoshields(s)),
      })

    return out.map((t) => ({ ...t, offTurn: t.offTurn || (waiting.value && t.unavailable === '') }))
  })
}
