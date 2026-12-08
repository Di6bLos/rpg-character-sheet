<script setup lang="ts">
// What a Library tab opens (a spell, a class, an entry, an NPC, a document), in the page's
// detail pane (`#lib-detail`, redesign `Lib`): beside the list on desktop and tablet, a pushed
// full-screen view with Back on phones. Takes UiDialog's slots (eyebrow, default, actions) so
// a tab swaps one for the other. Opening moves focus to the title; closing (×, Back, Esc)
// returns it to what opened it.
const props = defineProps<{ title: string }>()
const open = defineModel<boolean>({ required: true })
const { layout } = useBoardLayout()
const heading = ref<HTMLElement | null>(null)
const titleId = useId()
let opener: HTMLElement | null = null

watch(
  () => [open.value, props.title] as const,
  async ([isOpen], before) => {
    // Open from a link as the page loads: leave focus where the page starts.
    if (!isOpen || !before) return
    const active = document.activeElement as HTMLElement | null
    if (!before?.[0] && active && !active.closest('.ldetail')) opener = active
    await nextTick()
    heading.value?.focus({ preventScroll: true })
    heading.value?.closest('.ldetail__scroll')?.scrollTo({ top: 0 })
  },
  { immediate: true },
)

function close() {
  open.value = false
  const back = opener
  opener = null
  if (back?.isConnected) nextTick(() => back.focus({ preventScroll: true }))
}
</script>

<template>
  <Teleport defer to="#lib-detail">
    <article v-if="open" class="panel ldetail" :aria-labelledby="titleId" @keydown.esc.stop="close">
      <header class="ldetail__head" :class="{ 'ldetail__head--phone': layout === 'phone' }">
        <button
          v-if="layout === 'phone'"
          type="button"
          class="btn btn--ghost ldetail__back"
          @click="close"
        >
          ‹ Back
        </button>
        <div class="ldetail__title">
          <slot name="eyebrow" />
          <h2 :id="titleId" ref="heading" tabindex="-1">{{ title }}</h2>
        </div>
        <button
          v-if="layout !== 'phone'"
          type="button"
          class="btn btn--ghost btn--icon ldetail__close"
          :aria-label="`Close ${title}`"
          @click="close"
        >
          ×
        </button>
      </header>
      <div class="ldetail__scroll">
        <slot />
      </div>
      <footer v-if="$slots.actions" class="ldetail__actions">
        <slot name="actions" />
      </footer>
    </article>
  </Teleport>
</template>

<style scoped lang="scss">
.ldetail {
  --accent-text: var(--accent-ink);

  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
}

.ldetail__head {
  flex: none;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 16px 16px 10px;
  border-bottom: 1px solid var(--panel-line);

  h2 {
    margin: 0;
    font-size: 20px;
    line-height: 1.2;

    // Focus lands here for screen readers; it's not a control, so no ring.
    &:focus {
      outline: none;
    }
  }
}

// Phones: Back on a row of its own, the title block under it.
.ldetail__head--phone {
  flex-direction: column;
  align-items: stretch;
  gap: 6px;

  .ldetail__back {
    align-self: flex-start;
  }
}

.ldetail__title {
  flex: 1 1 0;
  min-width: 0;
}

.ldetail__back {
  flex: none;
  min-height: 44px;
  margin: -6px 0 0 -6px;
}

.ldetail__close {
  flex: none;
}

.ldetail__scroll {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 16px 18px;
  scrollbar-width: thin;
}

.ldetail__actions {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 16px 14px;
  border-top: 1px solid var(--panel-line);

  &:empty {
    display: none;
  }
}
</style>
