<script setup lang="ts">
// The hero's skill checks as a dropdown inside the dice roller (`DiceRoller`), under its
// Advantage / Disadvantage: a "Skills" header with a fold chevron opens the list in place, and
// it stays open across rolls until the player closes it (`useBattleSkills().open`, remembered
// per browser). Each row is the sheet's own `SheetSkillRow`: the name with what the skill is for,
// its stat, the value with its breakdown in a tooltip (stat, points, the cap, conditions, Helped;
// 5e and PF2e: proficiency, items, effects) and Roll. Rolls use the sheet's rules
// (`useBoardChecks`) with the roller's `odds`, show in the dice tray and the result bar and post
// to party chat. Rendered only while `useBattleSkills().available`, inside the hero's editor.
const props = defineProps<{
  /** The roller's Advantage / Disadvantage (signed, −2 = 2× advantage). */
  odds: number
}>()

const skills = useBattleSkills()
const checks = useBoardChecks()
const { canEdit, draft } = useSheet()
const uid = useId()
// 5e and PF2e advantage doesn't stack: one level at most.
const odds = computed(() => {
  const max = draft.value.system === 'nimble' ? 9 : 1
  return Math.max(-max, Math.min(max, props.odds))
})
const oddsNote = computed(() => {
  const n = Math.abs(odds.value)
  if (!n) return ''
  return `${n > 1 ? `${n}× ` : ''}${odds.value < 0 ? 'advantage' : 'disadvantage'}`
})
</script>

<template>
  <div class="skills" :class="{ 'is-open': skills.open.value }">
    <button
      type="button"
      class="skills__head"
      :aria-expanded="skills.open.value"
      :aria-controls="`${uid}-list`"
      @click="skills.open.value = !skills.open.value"
    >
      <span class="skills__h">Skills</span>
      <span v-if="oddsNote" class="skills__odds">rolls with {{ oddsNote }}</span>
      <svg
        class="skills__chev"
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
    <div v-show="skills.open.value" :id="`${uid}-list`" class="skills__list">
      <SheetSkillRow
        v-for="c in checks.skills.value"
        :key="c.key"
        :name="c.name"
        :sub="c.sub"
        :help="c.help"
        :value="c.value"
        :breakdown="c.breakdown"
        :changed="c.changed"
        :disabled="!canEdit"
        :roll-label="`Roll ${c.name} ${c.value}${oddsNote ? ` with ${oddsNote}` : ''}`"
        @roll="checks.roll(c, odds)"
      />
    </div>
  </div>
</template>

<style scoped lang="scss">
.skills {
  border-top: 1px solid var(--track);
}

.skills__head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 32px;
  padding: 4px 0;
  border: 0;
  background: none;
  color: var(--page-text);
  font: inherit;
  text-align: left;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
    border-radius: 4px;
  }
}

.skills__h {
  font-size: 13px;
  font-weight: 600;
}

.skills__odds {
  font-size: 12px;
  color: var(--page-muted);
}

.skills__chev {
  margin-left: auto;
  color: var(--accent-text);
  transition: transform 0.2s ease;

  .is-open & {
    transform: rotate(180deg);
  }
}

.skills__list :deep(.skill) {
  gap: 8px;
  font-size: 13px;
}

.skills__list :deep(.skill:last-child) {
  border-bottom: 0;
}

@media (hover: none) and (pointer: coarse) {
  .skills__head {
    min-height: 44px;
  }

  // The value is the tooltip's tap target on touch: give it a full-size one.
  .skills__list :deep(.skill__value) {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    min-height: 44px;
    min-width: 44px;
    border-bottom: 0;
    text-decoration: underline dotted var(--line-strong);
  }
}

@media (prefers-reduced-motion: reduce) {
  .skills__chev {
    transition: none;
  }
}
</style>
