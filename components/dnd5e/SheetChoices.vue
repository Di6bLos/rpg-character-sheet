<script setup lang="ts">
// The 5e sheet's Choices in play panel (utils/dnd5eChoices.ts): the picks a hero's features let
// it make again after a rest or as it plays, each with what it does and when it may change.
// A builder pick (Fiendish Resilience's type, the Circle of the Land's land, Dread Allegiance,
// the Transmuter's Stone's benefit) rewrites the sheet at its level (utils/dnd5eChoiceEdit.ts);
// the rest (the Mystic Brew drunk, Elemental Epitome's element, a borrowed skill, who holds the
// stone) are kept in `picksNow` and work through the modifiers. Hidden when the hero has none.
import type { Dnd5eSheet } from '~/types/sheets'
import { DND5E_SKILLS, type Dnd5eBuildData } from '~/utils/dnd5eBuild'
import { choiceOptions, rechoose } from '~/utils/dnd5eChoiceEdit'
import {
  DND5E_PLAY_CHOICES,
  type Dnd5ePlayChoice,
  buildPick,
  nestedPick,
} from '~/utils/dnd5eChoices'
import { dnd5eHero } from '~/utils/dnd5ePlay'

const { draft, canEdit, say } = useSheet<Dnd5eSheet>()
const { data } = useDnd5eSheet()
const { claim, resultFor } = useResultOwner()
const sheet = computed(() => draft.value.sheet)
const level = computed(() => draft.value.level)

const rows = computed(() => {
  const hero = dnd5eHero(sheet.value, level.value)
  return DND5E_PLAY_CHOICES.filter((c) => hero.has(c.feature)).flatMap((c, i) => {
    const key = `choice:${i}:${c.feature}`
    if (c.how === 'build') {
      const pick = c.key ? buildPick(sheet.value, c.key) : null
      if (!pick || !data.value) return []
      const options = choiceOptions(data.value, c.key!)
      const value = pick.value[0] ?? ''
      const nested = options.find((o) => o.name === value)?.nested
      return [
        {
          c,
          key,
          options: options.map((o) => o.name),
          value,
          nested,
          nestedValue: nestedPick(sheet.value, c.key!)[0] ?? '',
        },
      ]
    }
    const options = c.options === 'skills' ? DND5E_SKILLS.map((k) => k.name) : (c.options ?? [])
    return [
      {
        c,
        key,
        options,
        value: sheet.value.picksNow?.[c.feature]?.[0] ?? '',
        nested: undefined,
        nestedValue: '',
      },
    ]
  })
})

function setBuild(c: Dnd5ePlayChoice, key: string, value: string, nested?: string) {
  if (!canEdit.value || !data.value || !c.key) return
  const types = choiceOptions(data.value, c.key).find((o) => o.name === value)?.nested
  const inner = types ? (nested && types.includes(nested) ? nested : types[0]) : undefined
  const ok = rechoose(sheet.value, level.value, data.value as Dnd5eBuildData, c.key, value, inner)
  claim(key, () =>
    say(
      ok
        ? `${c.feature}: ${value}${inner ? ` (${inner})` : ''}. ${c.note}`
        : `${c.feature}: can’t change it on this sheet.`,
    ),
  )
}

function setPlay(c: Dnd5ePlayChoice, key: string, value: string) {
  if (!canEdit.value) return
  const next = { ...sheet.value.picksNow }
  if (value) next[c.feature] = [value]
  else delete next[c.feature]
  sheet.value.picksNow = next
  claim(key, () => say(`${c.feature}: ${value || 'none'}.`))
}
</script>

<template>
  <section v-if="rows.length" class="panel stack" aria-labelledby="d5-choices-h">
    <UiFold name="Choices in play" />
    <div class="title-help">
      <h2 id="d5-choices-h">Choices in play</h2>
      <UiHelp
        label="About choices in play"
        text="Picks your features let you make again: after a rest, when you hand something over, or as you fight. Changing one updates your Resistances, Speed, saves, skills and spells at once."
      />
    </div>
    <div v-for="r in rows" :key="r.key" class="choice">
      <div class="choice__head">
        <strong>{{ r.c.feature }}</strong>
        <span class="small muted">{{ r.c.when }}</span>
      </div>
      <div class="choice__picks">
        <label class="field">
          <span class="caps">{{ r.c.label }}</span>
          <select
            class="input input--sm"
            :value="r.value"
            :disabled="!canEdit"
            @change="
              r.c.how === 'build'
                ? setBuild(r.c, r.key, ($event.target as HTMLSelectElement).value, r.nestedValue)
                : setPlay(r.c, r.key, ($event.target as HTMLSelectElement).value)
            "
          >
            <option v-if="r.c.how === 'play'" value="">None</option>
            <option v-for="o in r.options" :key="o" :value="o">{{ o }}</option>
          </select>
        </label>
        <label v-if="r.nested" class="field">
          <span class="caps">Type</span>
          <select
            class="input input--sm"
            :value="r.nestedValue"
            :disabled="!canEdit"
            @change="setBuild(r.c, r.key, r.value, ($event.target as HTMLSelectElement).value)"
          >
            <option v-for="o in r.nested" :key="o" :value="o">{{ o }}</option>
          </select>
        </label>
      </div>
      <small class="muted">{{ r.c.note }}</small>
      <p v-if="resultFor(r.key)" class="roll-status" role="status">{{ resultFor(r.key) }}</p>
    </div>
  </section>
</template>

<style scoped lang="scss">
.choice {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 0;
  border-top: 1px solid var(--track);
}

.choice__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
}

.choice__picks {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
}
</style>
