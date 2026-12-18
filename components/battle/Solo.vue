<script setup lang="ts">
// The solo battle screen (`/character/:id/battle`): one hero played from the battle board with
// no campaign, so a hero who sits at no table still has somewhere to play now that the sheet is
// for reference. The same hero column, turn bar, action tiles and skill checks as the campaign
// board, for every system, on one sheet editor (HeroEditor with `solo`: no tracker, no live link);
// the turn bar runs the sheet's own steps (New encounter → Initiative → Start / End turn → End
// encounter). No initiative strip, party, chat or Scribe: results go to the result bar (a no-op
// chat takes what the board would post). Desktop and tablet: hero column | turn bar and actions,
// the dice roller under the hero; phones: Actions / Hero / Dice tabs over the turn bar.
import type { useInitiative } from '~/composables/useInitiative'
import type { Character } from '~/types'
import type { AnySheet } from '~/types/sheets'
import { BATTLE_TAB_ICONS, type BottomTab } from '~/utils/appNav'

const props = defineProps<{ character: Character<AnySheet>; canEdit: boolean }>()

const { layout } = useBoardLayout()
const phone = computed(() => layout.value === 'phone')
const system = props.character.system

provideSoloBattle(system)
provideNoChat()
const current = provideBoardHero()
const dnd5e = provideBoardDnd5e()
const pf2e = provideBoardPf2e()
const result = provideBattleResult()
provideActionUndo(current, (label) => result.set(`Undid ${label}`))

const ready = computed(
  () =>
    !!current.value &&
    (system === 'dnd5e' ? !!dnd5e.value : system === 'pf2e' ? !!pf2e.value : true),
)
const skills = useBattleSkills()
watch(ready, (v) => skills.setAvailable(v), { immediate: true })
onBeforeUnmount(() => skills.setAvailable(false))

/** The turn bars read the tracker's order for their headline; solo there is none. */
const init = {
  order: ref([]),
  turnId: ref(null),
  round: ref(0),
} as unknown as ReturnType<typeof useInitiative>

type SoloTab = 'actions' | 'hero' | 'dice'
const tab = ref<SoloTab>('actions')
const tabs: BottomTab<SoloTab>[] = (['actions', 'hero', 'dice'] as const).map((id) => ({
  id,
  label: id === 'actions' ? 'Actions' : id === 'hero' ? 'Hero' : 'Dice',
  icon: BATTLE_TAB_ICONS[id],
  track: `Solo tab ${id}`,
}))
useOwnChrome(() => ({ bottom: phone.value }))
</script>

<template>
  <BattleHeroEditor
    :character="character"
    :can-edit="canEdit"
    campaign-name="Solo"
    :turn-character-id="null"
    :round="null"
    :down-summons="[]"
    solo
  />
  <AppBarTitle v-if="phone">{{ character.name }} · Solo</AppBarTitle>
  <AppBarSection>
    <div class="solo__bar">
      <span v-if="!phone" class="solo__title">{{ character.name }} · Solo battle</span>
      <NuxtLink :to="`/character/${character.id}`" class="btn btn--ghost btn--sm solo__back">
        Sheet
      </NuxtLink>
      <BattleUndoButton v-if="ready" :icon="phone" />
    </div>
  </AppBarSection>

  <div v-if="!ready" class="spinner" role="status" aria-label="Loading your hero" />
  <template v-else>
    <div v-if="phone" class="solo solo--phone">
      <section id="solo-panel" class="solo__tab" :aria-label="tab">
        <BattleActions v-if="tab === 'actions'" compact sheet />
        <template v-else-if="tab === 'hero'">
          <BattleDnd5eHero v-if="system === 'dnd5e'" compact />
          <BattlePf2eHero v-else-if="system === 'pf2e'" compact />
          <BattleHero v-else compact />
        </template>
        <section v-else class="panel solo__dice" aria-label="Dice">
          <DiceRoller skills />
        </section>
      </section>
      <BattleResultBar :init="init" />
      <div class="solo__turn">
        <BattleDnd5eTurnBar v-if="system === 'dnd5e'" compact :init="init" />
        <BattleDnd5eTurnBar v-else-if="system === 'pf2e'" compact pf2e :init="init" />
        <BattleTurnBar v-else compact :init="init" />
      </div>
      <AppBottomTabs
        v-model="tab"
        :tabs="tabs"
        panel-id="solo-panel"
        label="Solo battle"
        id-prefix="solo-tab"
        class="solo__tabs"
      />
    </div>
    <div v-else class="solo" :class="`solo--${layout}`">
      <aside class="solo__left" aria-label="Your hero">
        <BattleDnd5eHero v-if="system === 'dnd5e'" />
        <BattlePf2eHero v-else-if="system === 'pf2e'" />
        <BattleHero v-else />
        <section class="panel solo__dice" aria-label="Dice">
          <h2 class="solo__cap">Dice</h2>
          <DiceRoller skills />
        </section>
      </aside>
      <main id="battle-content" class="solo__centre">
        <BattleDnd5eTurnBar v-if="system === 'dnd5e'" :init="init" />
        <BattleDnd5eTurnBar v-else-if="system === 'pf2e'" pf2e :init="init" />
        <BattleTurnBar v-else :init="init" />
        <BattleActions :compact="layout === 'tablet'" />
      </main>
    </div>
  </template>
</template>

<style scoped lang="scss">
.solo__bar {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.solo__title {
  overflow: hidden;
  font-family: var(--font-heading);
  font-size: 15px;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.solo__back {
  min-height: 34px;
}

.solo {
  box-sizing: border-box;
  display: grid;
  grid-template-columns: 340px minmax(0, 1fr);
  gap: 16px;
  height: calc(100dvh - var(--bar-h));
  padding: 16px 20px;
}

.solo--tablet {
  grid-template-columns: 290px minmax(0, 1fr);
  gap: 12px;
  padding: 12px;
}

.solo__left,
.solo__centre {
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow-y: auto;
  scrollbar-width: thin;
}

.solo__dice {
  padding: 14px;
}

.solo__cap {
  margin: 0 0 8px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--panel-muted);
}

.solo--phone {
  display: flex;
  flex-direction: column;
  gap: 0;
  height: calc(100dvh - var(--bar-h));
  padding: 0;
}

.solo__tab {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 10px 12px;
  overflow-y: auto;
}

.solo__turn {
  flex: none;
  padding: 0 8px 8px;
}

.solo__tabs {
  flex: none;
}
</style>
