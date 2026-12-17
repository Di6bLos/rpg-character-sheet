<script setup lang="ts">
// PF2e sheet for reference, laid out like the Nimble sheet (SheetLayout): identity (portrait,
// name, the identity and details lines, the six attribute tiles), Vitals and Resources, Skills,
// Inventory, Feats & features, Spells (no Cast) and the story (components/pf2e/Sheet*.vue). Play
// is on the battle board; the strike and action state stays provided for the panels that read it.
import type { Pf2eAttr, Pf2eSheet } from '~/types/sheets'
import { sign } from '~/utils/dice'
import { isDead } from '~/utils/pf2ePlay'

const { draft, canEdit } = useSheet<Pf2eSheet>()
// The GM's HP and condition changes from the battle board, and spells allies cast on the hero.
useHeroEffects()
useHeroHpChanges()
useHeroLoot()
useHeroConditionChanges()
const sheet = computed(() => draft.value.sheet)

const ATTR_NAME: Record<Pf2eAttr, string> = {
  STR: 'Strength',
  DEX: 'Dexterity',
  CON: 'Constitution',
  INT: 'Intelligence',
  WIS: 'Wisdom',
  CHA: 'Charisma',
}

const dead = computed(() => isDead(sheet.value))

const identityBits = computed(() =>
  [
    sheet.value.lineage,
    sheet.value.heritage,
    sheet.value.background,
    sheet.value.class,
    sheet.value.subclass,
    sheet.value.deity,
  ].filter((b) => b?.trim()),
)

const details = computed(() => [
  { label: 'Key attribute', value: ATTR_NAME[sheet.value.keyAttr] },
  {
    label: 'XP',
    value: `${sheet.value.xp.toLocaleString()} / ${sheet.value.xpNext.toLocaleString()}`,
  },
])

const attrs = computed(() =>
  (Object.keys(ATTR_NAME) as Pf2eAttr[]).map((k) => ({
    k,
    v: sign(sheet.value.attrs[k]),
    name: ATTR_NAME[k],
    key: sheet.value.keyAttr === k,
  })),
)

watch(
  () => draft.value.level,
  (level) => {
    if (canEdit.value && sheet.value.level !== level) sheet.value.level = level
  },
  { immediate: true },
)

const strikesApi = providePf2eStrikes()
providePf2eActions(strikesApi)
providePf2eSpellAttacks()
const hasSpells = computed(
  () =>
    !!sheet.value.spellcasting ||
    !!sheet.value.focusSpells?.length ||
    !!sheet.value.archetypeCasting?.length,
)
</script>

<template>
  <SheetLayout :has-spells="hasSpells">
    <template #band>
      <section class="identity" aria-label="Identity">
        <SheetPortrait placeholder="Portrait" class="id-portrait">
          <template v-if="dead" #overlay>
            <SheetDeadOverlay :name="draft.name" />
          </template>
        </SheetPortrait>
        <div class="identity__body">
          <div class="stack" style="gap: 8px">
            <div class="row" style="gap: 10px">
              <span class="badge badge--pf2e">Pathfinder 2e</span>
              <span class="small muted"><SheetCampaignLink /></span>
            </div>
            <h1>{{ draft.name }}<span v-if="dead" class="dead-tag"> (dead)</span></h1>
            <div class="identity__line">
              <span
                >Level <strong>{{ draft.level }}</strong></span
              >
              <template v-for="bit in identityBits" :key="bit">
                <span aria-hidden="true">·</span><span>{{ bit }}</span>
              </template>
            </div>
            <div class="identity__details">
              <span v-for="d in details" :key="d.label"
                >{{ d.label }} <strong>{{ d.value }}</strong></span
              >
            </div>
          </div>
          <div class="stats">
            <div v-for="a in attrs" :key="a.k" class="stat" :class="{ 'stat--key': a.key }">
              <div class="stat__k">
                {{ a.k }}<template v-if="a.key"> · <abbr title="Key attribute">KEY</abbr></template>
              </div>
              <div class="stat__v">{{ a.v }}</div>
              <div class="stat__save">{{ a.name }}</div>
            </div>
          </div>
        </div>
      </section>
    </template>
    <template #vitals>
      <Pf2eSheetVitals />
      <Pf2eSheetResources />
    </template>
    <template #skills>
      <Pf2eSheetSkills />
    </template>
    <template #items>
      <Pf2eSheetInventory />
    </template>
    <template #abilities>
      <section class="panel stack" style="gap: 12px" aria-labelledby="ft-h">
        <UiFold name="All abilities" />
        <div class="title-help">
          <h2 id="ft-h">Feats &amp; features</h2>
          <UiHelp
            label="About feats"
            text="Your ancestry, class, skill and general feats and class features, each with its text. Archetype feats gather under their archetype; after a dedication, take two more of its feats before another dedication (Player Core p. 215)."
          />
        </div>
        <Pf2eSheetFeats />
      </section>
    </template>
    <template #spells>
      <Pf2eSheetSpells v-if="sheet.spellcasting || sheet.focusSpells?.length" />
      <Pf2eSheetSpells
        v-for="c in sheet.archetypeCasting ?? []"
        :key="c.archetype"
        :archetype="c.archetype"
      />
    </template>
    <template #story>
      <NimbleSheetStory />
    </template>
  </SheetLayout>
</template>

<style scoped lang="scss">
@use '../../assets/styles/sheet-layout';
</style>
