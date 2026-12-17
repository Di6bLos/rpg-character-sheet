import type { ComputedRef, InjectionKey, Ref } from 'vue'
import type { MyCampaign, RosterEntry } from '~/types'
import {
  PENDING_HP_MS,
  estimateHp,
  overlayPendingHp,
  type HpShown,
  type PendingHp,
} from '~/utils/heroHpChange'

export type BoardMode = 'board' | 'console'

export interface CampaignBoardContext {
  mode: BoardMode
  campaignId: ComputedRef<string>
  campaign: ComputedRef<MyCampaign | null>
  /** The signed-in user runs this campaign. */
  isGm: ComputedRef<boolean>
  /**
   * The signed-in user helps run the table: the GM, an assistant the GM picked, or site staff
   * seated here (`campaignPowers`). Story secrets, invites and settings stay `isGm`.
   */
  canAssist: ComputedRef<boolean>
  /**
   * The encounter controls are showing: the console, for the GM or an assistant (GMs never
   * stay on the player board; an assistant switches between it and the console).
   */
  gmControls: ComputedRef<boolean>
  roster: Ref<RosterEntry[]>
  reloadRoster: () => Promise<void>
  /**
   * Shows the GM's HP change on the roster at once (`estimateHp`), until the hero's sheet
   * saves what its own rules made of it; `dropHpGuess` takes it back (the send failed).
   */
  guessHp: (characterId: string, amount: number) => void
  dropHpGuess: (characterId: string) => void
  /** `/campaigns/:id/board` or `/campaigns/:id/gm`. */
  base: ComputedRef<string>
}

const KEY: InjectionKey<CampaignBoardContext> = Symbol('campaign-board')

/** Created by the board / console parent page; every tab reads it with `useCampaignBoard()`. */
export function provideCampaignBoard(mode: BoardMode): CampaignBoardContext & {
  loading: Ref<boolean>
  load: () => Promise<void>
} {
  const route = useRoute()
  const store = useCampaignStore()
  const snackbar = useSnackbarStore()

  const campaignId = computed(() => String(route.params.id))
  const campaign = computed(() => store.byId(campaignId.value))
  const isGm = computed(() => campaign.value?.myRole === 'gm')
  const canAssist = computed(() => isGm.value || !!campaign.value?.myAssist)
  const gmControls = computed(() => canAssist.value && mode === 'console')
  const roster = ref<RosterEntry[]>([])
  const loading = ref(true)
  const base = computed(
    () => `/campaigns/${campaignId.value}/${mode === 'console' ? 'gm' : 'board'}`,
  )

  const hpGuesses = new Map<string, PendingHp>()

  function shownHp(entry: RosterEntry): HpShown {
    return { hp: entry.summary?.hp ?? 0, tempHp: entry.summary?.tempHp ?? 0 }
  }
  function setShown(entry: RosterEntry, hp: HpShown) {
    entry.summary = { ...entry.summary, hp: hp.hp, tempHp: hp.tempHp }
  }

  async function reloadRoster() {
    const rows = await store.roster(campaignId.value)
    if (hpGuesses.size) {
      const loaded = new Map<string, HpShown>()
      for (const e of rows) if (e.character_id) loaded.set(e.character_id, shownHp(e))
      const { shown, left } = overlayPendingHp(loaded, hpGuesses, Date.now())
      hpGuesses.clear()
      for (const [id, p] of left) hpGuesses.set(id, p)
      for (const e of rows) {
        const hp = e.character_id ? shown.get(e.character_id) : undefined
        if (hp) setShown(e, hp)
      }
    }
    roster.value = rows
  }

  function guessHp(characterId: string, amount: number) {
    const entry = roster.value.find((e) => e.character_id === characterId)
    if (!entry) return
    const now = shownHp(entry)
    const before = hpGuesses.get(characterId)
    const guess = estimateHp(now, entry.summary?.hpMax ?? 0, amount)
    hpGuesses.set(characterId, {
      base: before?.base ?? now,
      guess,
      until: Date.now() + PENDING_HP_MS,
    })
    setShown(entry, guess)
  }

  function dropHpGuess(characterId: string) {
    hpGuesses.delete(characterId)
  }

  async function load() {
    loading.value = true
    try {
      await store.fetchMine()
      if (campaign.value) await reloadRoster()
    } catch (err) {
      snackbar.error(err, 'Could not load the campaign')
    } finally {
      loading.value = false
    }
  }

  const ctx: CampaignBoardContext = {
    mode,
    campaignId,
    campaign,
    isGm,
    canAssist,
    gmControls,
    roster,
    reloadRoster,
    guessHp,
    dropHpGuess,
    base,
  }
  provide(KEY, ctx)
  return { ...ctx, loading, load }
}

export function useCampaignBoard(): CampaignBoardContext {
  const ctx = inject(KEY)
  if (!ctx) throw new Error('useCampaignBoard() must be used inside a campaign board page')
  return ctx
}

/** Like `useCampaignBoard()`, but null outside a campaign board page (shared components). */
export function useCampaignBoardOptional(): CampaignBoardContext | null {
  return inject(KEY, null)
}
