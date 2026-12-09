<script setup lang="ts">
// The battle board's sheet editor for the player's hero (see HeroScope): creates it, runs
// the board's automatic turn steps and hands it to HeroScope (BOARD_HERO), which gives it
// to the board, with the live link to the table (`useBattleLiveHero`: Nimble and 5e). It renders
// nothing: it sits beside the board, so the board stays mounted when the hero loads or changes.
// Nimble runs the board's turn steps (useBoardTurnSteps); a 5e or PF2e hero's turn follows the
// tracker as on the full sheet (useDnd5eTrackerTurnSteps, usePf2eTrackerTurnSteps). A 5e hero
// also gets the 5e sheet state (BattleDnd5eApis), and its summons the GM drops to 0 HP drop on
// its sheet (useDnd5eBoardSummons); a PF2e hero gets the PF2e sheet state (BattlePf2eApis).
// `basic`: the editor is only there for the GM's HP and condition changes.
import type { Character } from '~/types'
import type { AnySheet } from '~/types/sheets'

const props = defineProps<{
  character: Character<AnySheet>
  canEdit: boolean
  campaignName: string
  turnCharacterId: string | null
  round: number | null
  downSummons: string[]
  basic?: boolean
  /** The solo battle screen: a plain sheet editor, no tracker, no live link to a table. */
  solo?: boolean
}>()

const editor = props.solo
  ? provideSheetEditor(props.character, {
      canEdit: props.canEdit,
      campaignName: props.campaignName,
      campaignId: null,
    })
  : provideBoardSheetEditor(props.character, {
      canEdit: toRef(props, 'canEdit'),
      campaignName: props.campaignName,
    })
if (props.solo) watch(toRef(props, 'canEdit'), (on) => (editor.canEdit.value = on))
const tracker = {
  characterId: props.character.id,
  // Away from the encounter the tracker's turns don't reach the sheet (it's out of combat;
  // an Undo putting the turn back on them doesn't start it), nor before the hero's tracker row
  // has loaded (until then `trackerAway` reads false, and a reload while away rejoined the fight).
  turnCharacterId: computed(() =>
    editor.trackerAway.value || !editor.onTracker.value ? null : props.turnCharacterId,
  ),
  round: toRef(props, 'round'),
}
const system = props.character.system
// Solo: the sheet's own turn steps (New encounter → Start / End turn), with no tracker to follow.
if (!props.solo) {
  if (system === 'nimble' && !props.basic) {
    useBoardTurnSteps(editor, { ...tracker, downSummons: toRef(props, 'downSummons') })
    // Party cards stay live, and the turn passes once the hero is out of actions.
    useBattleLiveHero(editor, tracker)
  } else if (system === 'pf2e') {
    usePf2eTrackerTurnSteps(editor, tracker)
    // Party cards stay live and End turn passes the turn (the out-of-actions pass reads
    // Nimble's actions, so it stays off).
    if (!props.basic) useBattleLiveHero(editor, tracker)
  } else if (system === 'dnd5e') {
    useDnd5eTrackerTurnSteps(editor, tracker)
    if (!props.basic) {
      useDnd5eBoardSummons(editor, { ...tracker, downSummons: toRef(props, 'downSummons') })
      // Party cards stay live and End turn passes the turn (the out-of-actions pass reads
      // Nimble's actions, so it stays off).
      useBattleLiveHero(editor, tracker)
    }
  }
}

const host = inject(BOARD_HERO, null)
if (host) {
  host.value = editor
  onBeforeUnmount(() => {
    if (host.value === editor) host.value = null
  })
}
</script>

<template>
  <BattleDnd5eApis v-if="system === 'dnd5e' && !basic" />
  <BattlePf2eApis v-else-if="system === 'pf2e' && !basic" />
</template>
