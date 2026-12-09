<script setup lang="ts">
// The account menu's items, in one place for every menu that carries them: the bar's
// account popover, the phone's Me sheet and the phone battle board's campaign menu. With
// `nav` the app's sections come first, for screens whose own bar replaces the app's.
// "Show others' dice" sits by Manual dice, kept per browser (`useDiceAnimation`).
// `role`: 'menu' inside a popup menu (items are menuitems), 'group' inside a dialog or list.
import { APP_LINKS, navCurrent } from '~/utils/appNav'

const props = withDefaults(defineProps<{ nav?: boolean; role?: 'menu' | 'group' }>(), {
  nav: false,
  role: 'menu',
})
const emit = defineEmits<{ done: [] }>()

const auth = useAuthStore()
const route = useRoute()
const { ownDice, savingDice, toggleOwnDice, signOut } = useAccountMenu()
const dicePrefs = useDiceAnimation()
const item = computed(() => (props.role === 'menu' ? 'menuitem' : undefined))

async function onSignOut() {
  emit('done')
  await signOut()
}
</script>

<template>
  <div class="acct">
    <div class="acct__who">
      <strong>{{ auth.profile?.display_name }}</strong>
      <span class="muted small">@{{ auth.profile?.handle }}</span>
    </div>
    <template v-if="props.nav">
      <NuxtLink
        v-for="link in APP_LINKS"
        :key="link.to"
        :to="link.to"
        :role="item"
        :aria-current="navCurrent(route.path, link.match) ? 'page' : undefined"
        @click="emit('done')"
        >{{ link.label }}</NuxtLink
      >
      <hr class="acct__rule" />
    </template>
    <NuxtLink v-if="auth.isStaff" to="/admin" :role="item" @click="emit('done')"
      >Admin area</NuxtLink
    >
    <button
      type="button"
      :role="props.role === 'menu' ? 'menuitemcheckbox' : 'switch'"
      class="acct__toggle"
      :aria-checked="ownDice"
      :disabled="savingDice || auth.isSuspended"
      title="The app checks things off but rolls nothing; you roll at the table. For all your heroes."
      @click="toggleOwnDice"
    >
      Manual dice
      <span class="acct__switch" aria-hidden="true"><span /></span>
    </button>
    <button
      type="button"
      :role="props.role === 'menu' ? 'menuitemcheckbox' : 'switch'"
      class="acct__toggle"
      :aria-checked="dicePrefs.showOthers.value"
      title="Other players' rolls at a campaign board, on this screen. Yours still go to the table."
      @click="dicePrefs.setShowOthers(!dicePrefs.showOthers.value)"
    >
      Show others' dice
      <span class="acct__switch" aria-hidden="true"><span /></span>
    </button>
    <NuxtLink to="/settings" :role="item" @click="emit('done')">Settings</NuxtLink>
    <button type="button" :role="item" @click="onSignOut">Sign out</button>
  </div>
</template>

<style scoped lang="scss">
.acct {
  display: flex;
  flex-direction: column;

  > a,
  > button {
    display: flex;
    align-items: center;
    min-height: 44px;
    padding: 0 12px;
    border: 0;
    background: none;
    color: var(--panel-text);
    font: inherit;
    text-decoration: none;
    text-align: left;
    border-radius: min(var(--radius-control), 8px);
    cursor: pointer;

    &:hover {
      background: var(--accent-tint);
    }

    &[aria-current='page'] {
      font-weight: 700;
      box-shadow: inset 2px 0 0 var(--accent);
    }
  }
}

.acct__who {
  display: flex;
  flex-direction: column;
  padding: 8px 12px 12px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--panel-line);
}

.acct__rule {
  border: 0;
  border-top: 1px solid var(--panel-line);
  margin: 4px 0;
}

.acct__toggle {
  justify-content: space-between;
  gap: 12px;

  &:disabled {
    cursor: progress;
  }
}

// A small switch drawn for the item (the item itself is the checkbox).
.acct__switch {
  position: relative;
  flex: none;
  width: 34px;
  height: 20px;
  border-radius: 999px;
  background: var(--panel-track);
  box-shadow: inset 0 0 0 1px var(--panel-line);
  transition: background 0.15s;

  span {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--panel-muted);
    transition: transform 0.15s;
  }

  [aria-checked='true'] > & {
    background: var(--accent);

    span {
      background: var(--on-accent);
      transform: translateX(14px);
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  .acct__switch,
  .acct__switch span {
    transition: none;
  }
}
</style>
