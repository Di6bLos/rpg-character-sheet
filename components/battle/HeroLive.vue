<script setup lang="ts">
// Renders nothing: applies what reaches the seated hero from elsewhere while the battle
// board is open (statuses other heroes give, like Helped, and the GM's HP and condition
// changes). HeroScope mounts it once beside the board, so it runs on every frame and tab
// (the phone shows the hero column only on its Hero tab). `basic` (PF2e) gets the same:
// the GM's changes and the buffs and healing allies cast on the hero.
defineProps<{ basic?: boolean }>()
// Every system: PF2e (the basic editor) takes the buffs allies cast on it.
useHeroEffects()
useHeroHpChanges({ announce: useAnnounce() })
useHeroLoot()
useHeroConditionChanges()
</script>

<!-- eslint-disable-next-line vue/valid-template-root -->
<template></template>
