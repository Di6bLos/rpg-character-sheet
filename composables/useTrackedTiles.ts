// The battle board's tiles for abilities that trigger off what the hero did or what happened to
// them, rather than being spent from a counter: moving (Thunderous Steps, Eager for Battle),
// landing (Into the Fray), a hit on its way in (Autoshields). Each reads the state
// utils/nimbleTracked.ts keeps and says why it can't be used yet.
import type { NimbleSheet } from '~/types/sheets'
import type { BattleTile } from '~/composables/useBattleActions'
import {
  FRAY_LANDED,
  armAutoshields,
  autoshieldsWhy,
  eagerMove,
  eagerMoveWhy,
  moveAction,
  nimbleSpeed,
  spacesMoved,
  stompThunderously,
  thunderousSteps,
} from '~/utils/nimbleTracked'

const BASE = { tier: null, actions: 0, mana: 0, dice: '', school: null } as const

export function useTrackedTiles(onResult: (message: string) => void) {
  const { draft, canEdit } = useSheet<NimbleSheet>()
  const sheet = computed(() => draft.value.sheet)
  const prepaid = useState(`nimble-prepaid-${draft.value.id}`, () => 0)
  const waiting = computed(() => sheet.value.inEncounter && !sheet.value.turnActive)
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
