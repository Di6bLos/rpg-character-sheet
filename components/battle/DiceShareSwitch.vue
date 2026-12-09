<script setup lang="ts">
// The GM's "Share dice with the table" switch (`useDiceShareSetting`), in the ⋯ menus of
// the desktop turn bar and the phone bar and in the Table section. Compact (phone): bigger
// type for the 44px rows.
defineProps<{ compact?: boolean }>()

const setting = useDiceShareSetting()
const on = computed({
  get: () => setting?.on.value ?? true,
  set: (value: boolean) => void setting?.set(value),
})
</script>

<template>
  <div v-if="setting" class="dice-share" :class="{ 'dice-share--compact': compact }">
    <UiSwitch
      v-model="on"
      label="Share dice with the table"
      small
      :disabled="setting.saving.value"
    />
    <small
      >Players' rolls show to the table; yours stay hidden. Off: no one sees them, you
      included</small
    >
  </div>
</template>

<style scoped lang="scss">
.dice-share {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin-top: 4px;
  padding: 2px 10px 6px;
  border-top: 1px solid var(--line);
  color: var(--page-text);
  font-size: 13px;
  font-weight: 600;

  &:not(.dice-share--compact) :deep(.switch) {
    min-height: 32px;
  }

  small {
    font-size: 11px;
    font-weight: 400;
    color: var(--page-muted);
  }
}

.dice-share--compact {
  font-size: 14px;

  small {
    font-size: 12px;
  }
}
</style>
