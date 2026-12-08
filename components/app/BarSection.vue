<script setup lang="ts">
// A page's own controls in the app bar (AppBar's section, after the nav): its primary
// action, a save state, a back link. Rendered into the bar wherever the page puts this.
</script>

<template>
  <Teleport defer to="#app-bar-section"><slot /></Teleport>
</template>
