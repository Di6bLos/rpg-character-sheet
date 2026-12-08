<script setup lang="ts">
// The hero builders' frame (redesign `Build*`): the app bar says which builder and step it is
// and offers Discard; desktop lays out a step rail | the choice | the hero building up, each
// column scrolling under the bar; tablet turns the rail into a strip over the choice and the
// preview; phone shows a progress strip, the choice and no preview. The Back / status /
// Continue footer owns the bottom on every size. The pages keep their own step logic.
export interface FlowStep {
  label: string
  /** What was picked ("Mage", "Elf, Ancient Elf"). Without one the rail says Not started,
   * Done or To do. */
  note?: string
  done?: boolean
}

const props = defineProps<{
  /** "New Nimble hero" */
  title: string
  steps: FlowStep[]
  current: number
  /** The Continue / Create button. */
  nextLabel: string
  busy?: boolean
  /** The footer's line: what's picked so far. */
  status?: string
  /** What the current step still needs ("Choose a hero class"): shown before the status. */
  todo?: string
  /** Shown in place of both once the player tried to go on. */
  error?: string
  /** Something was picked: Discard asks first. */
  dirty?: boolean
  /** Where Discard goes (Reconfigure: back to the sheet). */
  leaveTo?: string
  /** The leave button ("Discard", "Cancel"). */
  leaveLabel?: string
}>()

const emit = defineEmits<{ go: [index: number]; back: []; next: [] }>()

const { layout } = useBoardLayout()
const main = ref<HTMLElement | null>(null)
const progress = computed(() => Math.round(((props.current + 1) / props.steps.length) * 100))
const stepLine = computed(() => `step ${props.current + 1} of ${props.steps.length}`)

/** The furthest step opened: steps past it aren't marked done before the player gets there. */
const reached = ref(props.current)
watch(
  () => props.current,
  (now) => (reached.value = Math.max(reached.value, now)),
)
const rail = computed(() =>
  props.steps.map((s, i) => {
    const done = !!s.done && i <= reached.value
    return {
      ...s,
      done,
      note: s.note || (i > reached.value ? 'Not started' : done ? 'Done' : 'To do'),
    }
  }),
)

// A new step starts at its top.
watch(
  () => props.current,
  () =>
    nextTick(() => {
      if (layout.value === 'phone') window.scrollTo({ top: 0 })
      else main.value?.scrollTo({ top: 0 })
    }),
)

// --- Discard -------------------------------------------------------------------------
const discarding = ref(false)
function discard() {
  if (props.dirty) discarding.value = true
  else void navigateTo(props.leaveTo ?? '/characters')
}
function confirmDiscard() {
  discarding.value = false
  void navigateTo(props.leaveTo ?? '/characters')
}
</script>

<template>
  <AppBarTitle v-if="layout === 'phone'">{{ title }}</AppBarTitle>
  <AppBarSection>
    <span v-if="layout !== 'phone'" class="flow__where">
      {{ title }} <span class="flow__step">· {{ stepLine }}</span>
    </span>
    <span class="flow__grow" />
    <button type="button" class="btn btn--ghost btn--sm flow__discard" @click="discard">
      {{ leaveLabel ?? 'Discard' }}
    </button>
  </AppBarSection>

  <div class="flow" :class="`flow--${layout}`">
    <!-- Desktop rail / tablet strip -->
    <nav v-if="layout !== 'phone'" class="flow__steps" aria-label="Hero builder steps">
      <ol>
        <li v-for="(s, i) in rail" :key="s.label">
          <button
            type="button"
            class="flow__stp"
            :class="{ 'is-done': s.done && i !== current }"
            :aria-current="i === current ? 'step' : undefined"
            :aria-label="`Step ${i + 1} of ${steps.length}: ${s.label}${s.done ? ', done' : ''}${s.note ? `, ${s.note}` : ''}`"
            @click="emit('go', i)"
          >
            <span class="flow__dot" aria-hidden="true">{{
              s.done && i !== current ? '✓' : i + 1
            }}</span>
            <span class="flow__stp-text" aria-hidden="true">
              <b>{{ s.label }}</b>
              <span v-if="layout === 'desktop' && s.note" class="flow__note">{{ s.note }}</span>
            </span>
          </button>
        </li>
      </ol>
    </nav>

    <!-- Phone progress strip -->
    <nav v-else class="flow__progress" aria-label="Hero builder steps">
      <p class="flow__progress-line">
        <span class="flow__progress-n">Step {{ current + 1 }} of {{ steps.length }}</span>
        <b>{{ steps[current]?.label }}</b>
      </p>
      <ol class="flow__segs">
        <li v-for="(s, i) in rail" :key="s.label">
          <button
            type="button"
            class="flow__seg"
            :class="{ 'is-done': s.done, 'is-now': i === current }"
            :aria-current="i === current ? 'step' : undefined"
            :aria-label="`Step ${i + 1}: ${s.label}${s.done ? ', done' : ''}`"
            @click="emit('go', i)"
          />
        </li>
      </ol>
    </nav>

    <section ref="main" class="flow__main" :aria-label="steps[current]?.label">
      <slot />
    </section>

    <aside v-if="layout !== 'phone' && $slots.preview" class="flow__preview" aria-label="Your hero">
      <slot name="preview" />
    </aside>

    <footer class="flow__foot">
      <button
        type="button"
        class="btn btn--ghost flow__back"
        :disabled="current === 0"
        @click="emit('back')"
      >
        ‹ Back
      </button>
      <p class="flow__status" aria-live="polite">
        <span v-if="error" class="flow__error" role="alert">{{ error }}</span>
        <span v-else-if="todo" class="flow__todo">To continue: {{ todo }}</span>
        <span v-else-if="status">{{ status }}</span>
      </p>
      <span
        v-if="layout === 'desktop'"
        class="flow__bar"
        role="progressbar"
        :aria-valuenow="current + 1"
        aria-valuemin="1"
        :aria-valuemax="steps.length"
        :aria-label="`Step ${current + 1} of ${steps.length}`"
        ><span :style="{ width: `${progress}%` }"
      /></span>
      <button type="button" class="btn flow__next" :disabled="busy" @click="emit('next')">
        {{ nextLabel }}
      </button>
    </footer>
  </div>

  <UiDialog v-model="discarding" title="Discard this hero?" width="420px">
    <p>Your picks so far are lost. Nothing has been saved.</p>
    <template #actions>
      <button type="button" class="btn btn--ghost" @click="discarding = false">
        Keep building
      </button>
      <button type="button" class="btn btn--danger" @click="confirmDiscard">Discard</button>
    </template>
  </UiDialog>
</template>

<style scoped lang="scss">
.flow__where {
  font-size: 13px;
  color: var(--page-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.flow__step {
  color: var(--page-muted);
}

.flow__grow {
  flex: 1 1 0;
}

.flow__discard {
  flex: none;
  min-height: 34px;

  @media (max-width: 1279px) {
    min-height: 44px;
  }
}

// --- Frame ---
.flow {
  display: grid;
  gap: 14px;
}

.flow--desktop {
  box-sizing: border-box;
  height: calc(100dvh - var(--bar-h, 48px));
  grid-template-columns: 220px minmax(0, 1fr) 340px;
  grid-template-rows: minmax(0, 1fr) auto;
  grid-template-areas:
    'steps main preview'
    'foot foot foot';
  padding: 16px 20px 0;
}

.flow--tablet {
  box-sizing: border-box;
  height: calc(100dvh - var(--bar-h, 56px));
  grid-template-columns: minmax(0, 1fr) 290px;
  grid-template-rows: auto minmax(0, 1fr) auto;
  grid-template-areas:
    'steps steps'
    'main preview'
    'foot foot';
  padding: 12px 16px 0;
}

.flow--phone {
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas: 'steps' 'main' 'foot';
  gap: 12px;
  padding: 12px 14px 0;
}

.flow__steps,
.flow__progress {
  grid-area: steps;
}

.flow__main {
  grid-area: main;
  min-width: 0;

  // A page's one-line intro above its step.
  :slotted(.flow-intro) {
    margin: 0 0 14px;
  }
}

.flow--desktop .flow__main,
.flow--tablet .flow__main,
.flow__preview {
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
}

.flow__preview {
  grid-area: preview;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

// --- Steps ---
.flow__steps ol {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.flow--tablet .flow__steps ol {
  flex-direction: row;
  overflow-x: auto;
  scrollbar-width: none;
}

.flow__stp {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  padding: 0 11px;
  border: 0;
  border-radius: 9px;
  background: none;
  color: var(--page-muted);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;

  &:hover {
    background: var(--accent-tint);
    color: var(--page-text);
  }

  &.is-done {
    color: var(--page-soft);
  }

  &[aria-current='step'] {
    background: var(--accent-tint);
    color: var(--accent-text);
  }
}

.flow--tablet .flow__stp {
  width: auto;
  white-space: nowrap;
}

.flow__dot {
  flex: none;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1px solid var(--line-strong, var(--line));
  font-size: 11px;
  font-weight: 700;

  .is-done & {
    border-color: transparent;
    background: color-mix(in srgb, var(--secondary) 22%, transparent);
    color: var(--secondary);
  }

  [aria-current='step'] & {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
}

.flow__stp-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;

  b {
    font-weight: 600;
  }
}

.flow__note {
  overflow: hidden;
  font-size: 11px;
  color: var(--page-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

// --- Phone progress ---
.flow__progress-line {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 0;
  font-size: 14px;
}

.flow__progress-n {
  font-size: 12px;
  color: var(--page-muted);
}

.flow__segs {
  display: flex;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;

  li {
    flex: 1 1 0;
  }
}

// A 6px segment inside a 44px-tall button, so it can be tapped.
.flow__seg {
  position: relative;
  display: block;
  width: 100%;
  height: 44px;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;

  &::before {
    content: '';
    position: absolute;
    inset: 19px 0;
    border-radius: 3px;
    background: var(--line);
  }

  &.is-done::before {
    background: var(--secondary);
    opacity: 0.7;
  }

  &.is-now::before {
    background: var(--accent);
    opacity: 1;
  }
}

// --- Footer ---
.flow__foot {
  grid-area: foot;
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 0 -20px;
  padding: 10px 20px calc(10px + env(safe-area-inset-bottom));
  border-top: 1px solid var(--line);
  background: var(--page-base);
}

.flow--tablet .flow__foot {
  margin: 0 -16px;
  padding-inline: 16px;
}

.flow--phone .flow__foot {
  position: sticky;
  bottom: 0;
  z-index: 5;
  margin: 0 -14px;
  padding-inline: 14px;
}

.flow__back,
.flow__next {
  flex: none;
  min-height: 44px;
}

.flow__status {
  flex: 1 1 0;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  font-size: 13px;
  color: var(--page-soft);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.flow--phone .flow__status {
  white-space: normal;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.flow__todo {
  color: var(--page-muted);
}

.flow__error {
  color: var(--danger-ink, var(--danger));
  font-weight: 600;
}

.flow__bar {
  flex: none;
  width: 120px;
  height: 6px;
  border-radius: 3px;
  background: var(--line);
  overflow: hidden;

  span {
    display: block;
    height: 100%;
    background: var(--accent);
    transition: width 0.2s;
  }
}
</style>
