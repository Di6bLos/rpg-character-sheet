<script setup lang="ts">
// D&D 5e (2024) sheet for reference, laid out like the Nimble sheet (SheetLayout): identity
// (portrait, name, the identity and details lines, the six ability tiles with their saves),
// Vitals and Resources, Skills, Inventory, Features & feats with Choices, Spells (no Cast), the
// background story and notes (components/dnd5e/Sheet*.vue). Play is on the
// battle board. Built heroes play from the 5e data (provideDnd5eSheet); a hand-made sheet uses what it
// holds (typed weapons, feature text) and sets its own skill proficiencies. Every theme styles
// it through the shared variables, as the Nimble and PF2e sheets. The GM's HP and condition
// changes from the battle board go through the 5e engine.
import type { Dnd5eAbility, Dnd5eSheet } from '~/types/sheets'
import { abilityMod, sign } from '~/utils/dice'
import { DND5E_ABILITY_NAME } from '~/utils/dnd5eBuild'
import { classLine, heroClasses, isDead, saveRow } from '~/utils/dnd5ePlay'

const { draft, canEdit } = useSheet<Dnd5eSheet>()
useHeroHpChanges()
useHeroLoot()
useHeroConditionChanges()
useHeroEffects()
const sheetApi = provideDnd5eSheet()
const { data } = sheetApi
provideDnd5eCasting(sheetApi)
const sheet = computed(() => draft.value.sheet)
const level = computed(() => draft.value.level)
const dead = computed(() => isDead(sheet.value))

const identityBits = computed(() =>
  [
    sheet.value.lineage,
    classLine(sheet.value, level.value, data.value),
    sheet.value.background,
    sheet.value.alignment,
  ].filter((b) => b?.trim()),
)

const details = computed(() =>
  [
    { label: 'Size', value: sheet.value.size ?? '' },
    { label: 'Languages', value: sheet.value.proficiencies?.languages.join(', ') ?? '' },
    {
      label: 'XP',
      value: `${(sheet.value.xp ?? 0).toLocaleString()} / ${(sheet.value.xpNext ?? 0).toLocaleString()}`,
    },
  ].filter((d) => d.value.trim() !== ''),
)

const primary = computed(() =>
  heroClasses(sheet.value, level.value).flatMap(
    (t) => data.value?.classes.find((c) => c.slug === t.slug)?.primaryAbility.abilities ?? [],
  ),
)

const ABILITIES: Dnd5eAbility[] = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']
const stats = computed(() =>
  ABILITIES.map((k) => {
    const save = saveRow(sheet.value, level.value, k)
    const score = sheet.value.abilities[k]
    return {
      k,
      name: DND5E_ABILITY_NAME[k],
      score,
      mod: sign(abilityMod(score)),
      save: `Save ${save.test.fail ? 'fails' : sign(save.test.bonus)}`,
      prof: save.prof > 0,
      key: primary.value.includes(k),
    }
  }),
)

const hasSpells = computed(() => !!sheet.value.castingStats || !!sheet.value.spells?.length)
</script>

<template>
  <SheetLayout :has-spells="hasSpells">
    <template #band>
      <section class="identity" aria-label="Identity">
        <SheetPortrait placeholder="Portrait" class="id-portrait">
          <template v-if="sheet.classSlug" #empty>
            <Dnd5eSigil :slug="sheet.classSlug" :size="140" class="nb-sigil" />
          </template>
          <template v-if="dead" #overlay>
            <SheetDeadOverlay :name="draft.name" />
          </template>
        </SheetPortrait>
        <div class="identity__body">
          <div class="stack" style="gap: 8px">
            <div class="row" style="gap: 10px">
              <span class="badge badge--dnd5e">D&amp;D 5e</span>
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
            <div v-if="details.length" class="identity__details">
              <span v-for="d in details" :key="d.label"
                >{{ d.label }} <strong>{{ d.value }}</strong></span
              >
            </div>
          </div>
          <div class="stats stats--six">
            <div
              v-for="s in stats"
              :key="s.k"
              class="stat"
              :class="{ 'stat--key': s.key }"
              :title="`${s.name} ${s.score}`"
            >
              <div class="stat__k">
                {{ s.k
                }}<template v-if="s.key"> · <abbr title="Primary ability">KEY</abbr></template>
              </div>
              <div class="stat__v">{{ s.mod }}</div>
              <div class="stat__save">
                {{ s.score }} · <span :class="{ 'save-prof': s.prof }">{{ s.save }}</span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </template>
    <template #vitals>
      <Dnd5eSheetVitals />
      <Dnd5eSheetResources />
      <Dnd5eSheetCompanions />
    </template>
    <template #skills>
      <Dnd5eSheetSkills />
    </template>
    <template #items>
      <Dnd5eSheetInventory />
    </template>
    <template #abilities>
      <Dnd5eSheetFeatures />
      <Dnd5eSheetChoices />
    </template>
    <template #spells>
      <Dnd5eSheetSpells v-if="hasSpells" />
    </template>
    <template #story>
      <NimbleSheetStory />
      <section class="panel stack" style="gap: 10px" aria-labelledby="d5-notes-h">
        <UiFold name="Notes" />
        <h2 id="d5-notes-h">Notes</h2>
        <textarea
          v-if="canEdit"
          v-model="sheet.notes"
          class="input notes"
          rows="4"
          aria-labelledby="d5-notes-h"
          placeholder="Anything to remember: allies, debts, the map's missing corner…"
        />
        <p v-else-if="sheet.notes" class="notes__read">{{ sheet.notes }}</p>
        <p v-else class="small muted">No notes yet.</p>
      </section>
    </template>
  </SheetLayout>
</template>

<style scoped lang="scss">
@use '../../assets/styles/sheet-layout';

.stats--six {
  grid-template-columns: repeat(6, minmax(0, 1fr));
}

@media (max-width: 720px) {
  .stats--six {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .stats--six .stat {
    padding: 10px 4px 8px;
  }

  .stats--six .stat__save {
    padding: 2px 0;
    font-size: 10px;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }
}

.save-prof {
  font-weight: 700;
  color: var(--accent-text);
}

.notes {
  min-height: 6em;
  field-sizing: content;
}

.notes__read {
  white-space: pre-wrap;
  font-size: 15px;
  line-height: 1.55;
}
</style>
