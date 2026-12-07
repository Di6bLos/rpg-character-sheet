<script setup lang="ts">
// The hero's skill checks in a modal, opened by the dice roller's Skills button
// (`useBattleSkills`). Each button rolls the check with the sheet's rules (`useBoardChecks`:
// Nimble `skillCheck`, 5e `rollTest`), shows it in the dice tray and the result bar and posts
// it to party chat; the modal closes so the roll is in view. Mounted once under HeroScope
// while the viewer plays a hero with the board's editor.
const skills = useBattleSkills()
const checks = useBoardChecks()
const { canEdit } = useSheet()
const { touch } = useBoardLayout()

onMounted(() => skills.setAvailable(true))
onBeforeUnmount(() => skills.setAvailable(false))

const query = ref('')
watch(skills.open, (on) => {
  if (on) query.value = ''
})
const list = computed(() => {
  const q = query.value.trim().toLowerCase()
  return q
    ? checks.skills.value.filter(
        (c) => c.name.toLowerCase().includes(q) || c.sub.toLowerCase().includes(q),
      )
    : checks.skills.value
})

function roll(c: (typeof checks.skills.value)[number]) {
  checks.roll(c)
  skills.open.value = false
}
</script>

<template>
  <UiDialog v-model="skills.open.value" title="Skill checks" width="640px">
    <div class="skills" :class="{ 'skills--touch': touch }">
      <label class="sr-only" for="battle-skill-q">Find a skill</label>
      <input
        id="battle-skill-q"
        v-model="query"
        class="input skills__q"
        type="search"
        placeholder="Find a skill"
        autocomplete="off"
      />
      <div class="skills__grid">
        <button
          v-for="c in list"
          :key="c.key"
          type="button"
          class="skills__btn"
          :disabled="!canEdit"
          :aria-label="`Roll ${c.name}, ${c.value} (${c.sub})`"
          @click="roll(c)"
        >
          <span class="skills__name">{{ c.name }}</span>
          <span class="skills__sub">{{ c.sub }}</span>
          <b class="skills__value">{{ c.value }}</b>
        </button>
      </div>
      <p v-if="!list.length" class="skills__empty">No skill matches that search.</p>
    </div>
  </UiDialog>
</template>

<style scoped lang="scss">
.skills {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.skills__q {
  min-height: 36px;
}

.skills__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 6px;

  .skills--touch & {
    gap: 8px;
  }
}

.skills__btn {
  display: grid;
  grid-template-columns: 1fr auto;
  grid-template-areas:
    'name value'
    'sub value';
  align-items: center;
  column-gap: 8px;
  padding: 6px 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--inset);
  color: var(--page-text);
  font: inherit;
  text-align: left;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: var(--accent);
  }

  &:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  &:disabled {
    cursor: default;
    opacity: 0.6;
  }

  .skills--touch & {
    min-height: 44px;
  }
}

.skills__name {
  grid-area: name;
  font-size: 13px;
  font-weight: 600;
}

.skills__sub {
  grid-area: sub;
  font-size: 11px;
  color: var(--page-muted);
}

.skills__value {
  grid-area: value;
  font-size: 15px;
}

.skills__empty {
  margin: 0;
  font-size: 13px;
  color: var(--page-muted);
}
</style>
