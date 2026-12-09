<script setup lang="ts">
// A 5e or PF2e hero's turn bar on the battle board (top of the centre column), the Nimble
// TurnBar's twin with the system's action economy: whose turn it is, the action circles and the
// Reaction (5e also the Bonus Action, object interaction and movement; Economy), the note
// (attacks left, Concentration, a death save due; PF2e's actions lost to stunned or slowed) and
// the sheet's turn steps (useDnd5eTurnSteps / usePf2eTurnSteps, as the sheet's Turn panel).
// Initiative goes to the GM's tracker; Start and End turn follow the tracker by themselves
// (HeroEditor). `pf2e`: the PF2e hero's model, whose results (the Initiative roll) go to the
// result bar and party chat. Compact (phone): one row, the headline with what's left as its sub
// line (once: the note may already say it) and the step button; the circles are on the Hero tab
// there.
import type { useInitiative } from '~/composables/useInitiative'
import { turnHeadline } from '~/utils/turnSteps'

const props = defineProps<{
  init: ReturnType<typeof useInitiative>
  compact?: boolean
  pf2e?: boolean
}>()

// Away from the GM's encounter, Rejoin is the way back in: no New / Join encounter.
const { draft, canEdit, gmEncounter, trackerAway } = useSheet()
const { touch } = useBoardLayout()
const announce = useAnnounce()
const { model } = props.pf2e ? usePf2eTurnSteps() : useDnd5eTurnSteps({ onResult: announce })
if (props.pf2e) {
  const result = useBattleResult()
  watch(
    () => model.value.result,
    (line) => {
      if (!line) return
      result.set(line)
      announce(line)
    },
  )
}
// End turn passes the GM's initiative to the next combatant.
const passTurn = usePassTurn(props.init)
const finishTurn = () => passTurn(() => model.value.finishTurn())
const active = computed(() => model.value.active)
const inEncounter = computed(() => model.value.inEncounter)

const headline = computed(() =>
  turnHeadline({
    order: props.init.order.value,
    turnId: props.init.turnId.value,
    round: props.init.round.value,
    mine: draft.value.id,
    turnActive: active.value,
    inEncounter: inEncounter.value,
  }),
)
const headMain = computed(() => headline.value.split(' · ')[0] ?? headline.value)
const headTail = computed(() => {
  const tail = headline.value.split(' · ').slice(1).join(' · ')
  return tail && tail.charAt(0).toUpperCase() + tail.slice(1)
})

/** The GM's encounter is running but this hero isn't on the tracker (seated heroes join on their own). */
const joining = computed(
  () => !!props.init.turnId.value && !inEncounter.value && !gmEncounter.value,
)
/** In the GM's encounter, someone else has the turn: Start turn waits for the tracker. */
const otherActing = computed(() => {
  if (!gmEncounter.value) return false
  const acting = props.init.order.value.find((c) => c.id === props.init.turnId.value)
  return !!acting && acting.character_id !== draft.value.id
})

const sub = computed(() =>
  [
    joining.value && !trackerAway.value
      ? "The GM's encounter is running: join it and roll Initiative."
      : '',
    trackerAway.value ? 'You left the encounter: Rejoin to come back as you left.' : '',
    inEncounter.value && model.value.initiative != null
      ? `Initiative ${model.value.initiative}`
      : '',
    model.value.note,
  ]
    .filter(Boolean)
    .join(' · '),
)
/** The note already starts with the actions left (dnd5eTurnLeft), so compact skips `leftText`. */
const noteHasLeft = computed(() => /^(\d+ actions? left|Action used)\b/.test(model.value.note))
const subRest = computed(() =>
  props.compact && !noteHasLeft.value
    ? [model.value.leftText, sub.value].filter(Boolean).join(' · ')
    : sub.value,
)
const subLine = computed(() => [headTail.value, subRest.value].filter(Boolean).join(' · '))
const steps = computed(() => model.value.steps)
</script>

<template>
  <section
    class="panel turn"
    :class="{ 'turn--now': active, 'turn--compact': compact, 'turn--touch': touch && !compact }"
    aria-label="Your turn"
  >
    <div class="turn__who">
      <strong class="turn__title" role="status" :title="headline"
        >{{ headMain }}<span v-if="headTail" class="sr-only"> · {{ headTail }}</span></strong
      >
      <span v-if="subLine" class="turn__sub" :title="subLine"
        ><span aria-hidden="true">{{ headTail }}{{ headTail && subRest ? ' · ' : '' }}</span
        >{{ subRest }}</span
      >
    </div>

    <BattleDnd5eEconomy v-if="!compact" class="turn__pips" :turn="model" :compact="touch" />

    <div class="turn__steps">
      <button
        v-if="steps.includes('encounter') && !trackerAway"
        type="button"
        class="btn btn--sm"
        :class="{ 'btn--ghost': !joining }"
        :disabled="!canEdit"
        @click="model.startEncounter()"
      >
        {{ joining ? 'Join encounter' : 'New encounter' }}
      </button>
      <button
        v-if="steps.includes('initiative') && !trackerAway"
        type="button"
        class="btn btn--sm btn--pulse"
        :disabled="!canEdit"
        @click="model.rollInitiative()"
      >
        Roll Initiative
      </button>
      <NimbleDiceEntry
        v-if="model.typed && !trackerAway"
        class="turn__entry"
        label="Your Initiative total"
        action="Set"
        signed
        :disabled="!canEdit"
        @submit="model.rollInitiative"
      />
      <button
        v-if="model.unsent !== null"
        type="button"
        class="btn btn--sm"
        :disabled="!canEdit"
        title="The initiative tracker didn't get your total: sends the same one again"
        @click="model.resendInitiative()"
      >
        Resend Initiative
      </button>
      <button
        v-if="steps.includes('endEncounter')"
        type="button"
        class="btn btn--quiet btn--sm"
        :disabled="!canEdit"
        :title="model.endEncounterTitle"
        @click="model.finishEncounter()"
      >
        End encounter
      </button>
      <button
        v-if="steps.includes('start')"
        type="button"
        class="btn btn--sm"
        :disabled="!canEdit || otherActing"
        :title="
          otherActing ? 'Not your turn yet: it starts when initiative reaches you' : undefined
        "
        @click="model.beginTurn()"
      >
        Start turn
      </button>
      <button
        v-else-if="steps.includes('round')"
        type="button"
        class="btn btn--ghost btn--sm"
        :disabled="!canEdit"
        @click="model.nextRound()"
      >
        New round
      </button>
      <button
        v-if="steps.includes('end')"
        type="button"
        class="btn btn--sm"
        :disabled="!canEdit"
        @click="finishTurn"
      >
        End turn
      </button>
      <BattleEncounterSeat />
    </div>
  </section>
</template>

<style scoped lang="scss">
@use '../../../assets/styles/battle-turn';
</style>
