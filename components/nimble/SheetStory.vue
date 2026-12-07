<script setup lang="ts">
// The hero's background story, written by the player (the rules background is in Identity),
// and the secret part only the player and their GM read (`secretBackstory`): the owner edits
// it here, the GM's read-only view shows it, and nobody else can open the sheet.
import type { Dnd5eSheet, NimbleSheet } from '~/types/sheets'

const { draft, canEdit } = useSheet<NimbleSheet | Dnd5eSheet>()
const sheet = computed(() => draft.value.sheet)
</script>

<template>
  <section class="panel stack story" aria-labelledby="nb-story-h">
    <UiFold name="Background" />
    <div class="title-help story__head">
      <h2 id="nb-story-h">Background</h2>
      <UiHelp
        label="About the background story"
        text="Your hero's story in your own words: where they come from, who they've lost, what drives them. Everyone in your campaign can read it; the secret backstory below only your GM can."
      />
      <span v-if="sheet.background" class="small muted">Background: {{ sheet.background }}</span>
    </div>
    <textarea
      v-if="canEdit"
      v-model="sheet.backstory"
      class="input story__text"
      rows="5"
      aria-labelledby="nb-story-h"
      placeholder="Where does your hero come from? Who did they leave behind, and what are they looking for?"
    />
    <p v-else-if="sheet.backstory" class="story__read">{{ sheet.backstory }}</p>
    <p v-else class="small muted">No background story yet.</p>

    <div class="story__secret">
      <h3 id="nb-secret-h" class="story__secret-h">
        Secret backstory <span class="small muted">· only you and your GM</span>
      </h3>
      <textarea
        v-if="canEdit"
        v-model="sheet.secretBackstory"
        class="input story__text"
        rows="3"
        aria-labelledby="nb-secret-h"
        placeholder="What your hero keeps hidden, for your GM's eyes only…"
      />
      <p v-else-if="sheet.secretBackstory" class="story__read" v-text="sheet.secretBackstory" />
      <p v-else class="small muted">No secret backstory.</p>
    </div>
  </section>
</template>

<style scoped lang="scss">
.story {
  gap: 10px;
}

.story__head {
  margin: 0;
}

.story__secret {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-left: 12px;
  border-left: 3px solid var(--accent);
}

.story__secret-h {
  margin: 0;
  font-size: 14px;
}

.story__read {
  white-space: pre-wrap;
  font-size: 15px;
  line-height: 1.55;
}

.story__text {
  min-height: 7.5em;
  field-sizing: content;
  max-height: 60vh;
  font-size: 15px;
  line-height: 1.55;
  resize: vertical;
}
</style>
