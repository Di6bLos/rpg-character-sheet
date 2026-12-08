<script setup lang="ts">
// "New hero": a dialog that picks the game system and opens its builder. Disabled with the
// reason when every character slot is taken or the account is suspended.
import { MAX_CHARACTERS } from '~/stores/character'
import { SYSTEMS } from '~/utils/systems'

// The caller's class and attributes go on the button (the dialog is a sibling root).
defineOptions({ inheritAttrs: false })

withDefaults(defineProps<{ variant?: 'primary' | 'ghost'; label?: string }>(), {
  variant: 'ghost',
  label: 'New hero',
})

const auth = useAuthStore()
const store = useCharacterStore()
const { layout } = useBoardLayout()
const open = ref(false)

const full = computed(() => store.loaded && store.characters.length >= MAX_CHARACTERS)
const why = computed(() =>
  auth.isSuspended
    ? 'Your account is suspended'
    : full.value
      ? `All ${MAX_CHARACTERS} character slots are in use`
      : '',
)

function go(system: string) {
  open.value = false
  void navigateTo(`/characters/new/${system}`)
}
</script>

<template>
  <button
    v-bind="$attrs"
    type="button"
    class="btn btn--sm"
    :class="{ 'btn--ghost': variant === 'ghost', 'new-hero--touch': layout !== 'desktop' }"
    :aria-disabled="!!why || undefined"
    :title="why || undefined"
    aria-haspopup="dialog"
    @click="!why && (open = true)"
  >
    {{ label }}
  </button>
  <UiDialog v-model="open" title="New hero" width="420px" sheet>
    <p class="muted small" style="margin: 0 0 12px">Which game is this hero for?</p>
    <div class="stack" style="gap: 8px">
      <button
        v-for="s in SYSTEMS"
        :key="s.id"
        type="button"
        class="btn btn--ghost btn--block"
        @click="go(s.id)"
      >
        {{ s.label }}
      </button>
    </div>
  </UiDialog>
</template>

<style scoped lang="scss">
.new-hero--touch {
  min-height: 44px;
}
</style>
