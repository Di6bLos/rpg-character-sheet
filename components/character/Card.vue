<script setup lang="ts">
// A hero card linking to the sheet: art, name, level and class, then the system pill (when
// `system`) and where the hero sits ("Acting now · Test Table", the table, or "No table").
import type { Character } from '~/types'
import type { AnySheet } from '~/types/sheets'
import type { HeroTone } from '~/utils/dashboard'
import { lineageLine } from '~/utils/sheetDefaults'
import { systemLabel } from '~/utils/systems'

defineProps<{
  character: Character<AnySheet>
  status: { text: string; tone: HeroTone }
  system?: boolean
}>()
</script>

<template>
  <NuxtLink :to="`/character/${character.id}`" class="hcard">
    <span class="hcard__art"><CharacterArt :character="character" :sigil="64" /></span>
    <span class="hcard__body">
      <b>{{ character.name }}</b>
      <span>Level {{ character.level }} · {{ lineageLine(character.sheet) }}</span>
      <span class="hcard__foot">
        <span v-if="system" class="badge hcard__sys" :class="`badge--${character.system}`">{{
          systemLabel(character.system)
        }}</span>
        <span class="hcard__status" :class="`tone--${status.tone}`">{{ status.text }}</span>
      </span>
    </span>
  </NuxtLink>
</template>

<style scoped lang="scss">
.hcard {
  --accent-text: var(--accent-ink);

  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border-radius: min(var(--radius-panel), 12px);
  border: 1px solid var(--panel-line);
  background: var(--panel-bg);
  color: var(--panel-text);
  text-decoration: none;

  &:hover,
  &:focus-visible {
    border-color: var(--accent);
  }
}

.hcard__art {
  height: 120px;
  border-bottom: 1px solid var(--panel-line);
  background: var(--panel-field);
}

.hcard__body {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 9px 11px 11px;

  > b,
  > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  > b {
    font-family: var(--font-heading);
    font-size: 16px;
  }

  > span {
    font-size: 11px;
    color: var(--panel-muted);
  }
}

.hcard__foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.hcard__sys {
  flex: none;
  font-size: 10px;
  padding: 2px 6px;
}

.hcard__status {
  max-width: 100%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tone--acting {
  color: var(--secondary, var(--accent-text));
  font-weight: 600;
}

.tone--table {
  color: var(--panel-soft);
}
</style>
