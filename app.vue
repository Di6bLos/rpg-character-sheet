<script setup lang="ts">
// One session recorder for the whole app, so leaving a campaign's board doesn't stop it.
provideSessionRecorder()
</script>

<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  <UiToast />
  <UiNotifications />
  <NimbleDiceTray />
</template>
