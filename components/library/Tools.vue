<script setup lang="ts">
// A Library tab's search and filters, placed by the page (redesign `Lib*`): the search in the
// app bar (inline over the list on phones), the system picker and filters in the left rail on
// desktop or the Filters sheet on tablet and phone.
const { layout } = useBoardLayout()
</script>

<template>
  <Teleport
    v-if="$slots.search"
    defer
    :to="layout === 'phone' ? '#lib-search' : '#app-bar-section'"
  >
    <div class="ltools__search" :class="{ 'ltools__search--bar': layout !== 'phone' }">
      <slot name="search" />
    </div>
  </Teleport>
  <Teleport defer :to="layout === 'desktop' ? '#lib-filters-rail' : '#lib-filters-sheet'">
    <div class="ltools__filters">
      <slot name="filters" />
    </div>
  </Teleport>
</template>

<style scoped lang="scss">
.ltools__search {
  width: 100%;

  :slotted(.input) {
    width: 100%;
  }
}

.ltools__search--bar {
  width: clamp(200px, 26vw, 320px);

  :slotted(.input) {
    min-height: 34px;
    padding-block: 6px;
  }
}

// Filters stack in one column in the rail and the sheet alike.
.ltools__filters {
  display: flex;
  flex-direction: column;
  gap: 14px;

  :slotted(.field) {
    width: 100%;
  }
}
</style>
