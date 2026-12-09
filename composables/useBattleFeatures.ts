import type { ComputedRef, InjectionKey } from 'vue'
import type { GameSystem } from '~/types'
import { battleFeatures, type BattleFeatures } from '~/utils/battleFeatures'

const SOLO: InjectionKey<GameSystem> = Symbol('solo-battle')

/** The solo battle screen (one hero, no campaign): its hero's system stands in for the campaign's. */
export function provideSoloBattle(system: GameSystem): void {
  provide(SOLO, system)
}

/** True on the solo battle screen: nothing is posted to a party. */
export function useSoloBattle(): boolean {
  return inject(SOLO, null) !== null
}

/**
 * This campaign's game system (the solo hero's on the solo screen); Nimble while it loads (and
 * outside a campaign board).
 */
export function useBattleSystem(): ComputedRef<GameSystem> {
  const board = useCampaignBoardOptional()
  const solo = inject(SOLO, null)
  return computed(() => board?.campaign.value?.system ?? solo ?? 'nimble')
}

/** The battle board's features for this campaign's system; Nimble's while it loads. */
export function useBattleFeatures(): ComputedRef<BattleFeatures> {
  const system = useBattleSystem()
  return computed(() => battleFeatures(system.value))
}
