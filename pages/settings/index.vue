<script setup lang="ts">
// Settings (design/screens/redesign Settings, SettingsTablet): one page of sections with a
// sticky list beside it (a chip row on phones) that follows the scroll. Changes save as they
// are made; the bar says so. Theme cards preview each theme in its own colours, corners and
// display face.
import { complementOf, onAccent } from '~/utils/contrast'
import { parseDice, rollDice } from '~/utils/dice'
import { DICE_SPEED, speedLabel } from '~/composables/useDiceAnimation'
import { ACCENTS, THEMES, accentVars, themeMeta, type ThemeId } from '~/utils/themes'

definePageMeta({ middleware: 'auth' })
useHead({ title: 'Settings · Lantern' })

const auth = useAuthStore()
const snackbar = useSnackbarStore()
const route = useRoute()
const { applySaved } = useTheme()
const diceAnim = useDiceAnimation()
const { layout } = useBoardLayout()
const { ownDice, savingDice, toggleOwnDice, signOut } = useAccountMenu()

const SECTIONS = [
  {
    id: 'appearance',
    name: 'Appearance',
    icon: 'M12 3a9 9 0 1 0 0 18 3 3 0 0 0 0-6 3 3 0 0 1 0-6 3 3 0 0 0 0-6ZM7.5 9h.01M7.5 15h.01',
  },
  {
    id: 'dice',
    name: 'Dice',
    icon: 'M7 3.5h10A3.5 3.5 0 0 1 20.5 7v10a3.5 3.5 0 0 1-3.5 3.5H7A3.5 3.5 0 0 1 3.5 17V7A3.5 3.5 0 0 1 7 3.5ZM8.5 8.5h.01M15.5 15.5h.01M12 12h.01',
  },
  {
    id: 'notifications',
    name: 'Notifications',
    icon: 'M6 10a6 6 0 1 1 12 0c0 4 2 5 2 5H4s2-1 2-5ZM10 20a2 2 0 0 0 4 0',
  },
  {
    id: 'ai',
    name: 'AI providers',
    icon: 'M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M6 18l2-2M16 8l2-2M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  },
  { id: 'npc-suggestions', name: 'NPC suggestions', icon: 'M12 3l8 9-8 9-8-9 8-9Z' },
  {
    id: 'account',
    name: 'Account',
    icon: 'M15 7a3 3 0 1 0-6 0 3 3 0 0 0 6 0ZM5 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2',
  },
] as const

// --- Look and notifications (saved as they change) -------------------------------------------
const theme = ref<ThemeId>(themeMeta(auth.profile?.theme).id)
const accent = ref<string | null>(auth.profile?.accent ?? null) // null = the theme's default
const diceColor = ref<string | null>(auth.profile?.dice_color ?? null) // null = the accent
const primaryColor = ref<string | null>(auth.profile?.primary_dice_color ?? null) // null = across
const notify = reactive({
  secret: auth.profile?.notify_secret ?? true,
  journal: auth.profile?.notify_journal ?? true,
  board: auth.profile?.notify_board ?? false,
})

const meta = computed(() => themeMeta(theme.value))
const activeAccent = computed(() => accent.value ?? meta.value.defaultAccent)
const diceHex = computed(() => diceColor.value ?? activeAccent.value)
const primaryAuto = computed(() => complementOf(diceHex.value))
const primaryHex = computed(() => primaryColor.value ?? primaryAuto.value)

/** Each theme card in that theme's own variables, the picked one with the picked accent. */
function themeVars(id: ThemeId) {
  const t = themeMeta(id)
  return accentVars(id, id === theme.value ? activeAccent.value : t.defaultAccent)
}

function pickTheme(id: ThemeId) {
  // Presets belong to a theme's mood and go back to its default; a custom colour stays.
  const custom = accent.value !== null && !ACCENTS.some((a) => a.hex === accent.value)
  if (!custom) accent.value = null
  theme.value = id
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error'
const saveState = ref<SaveState>('idle')
let timer: ReturnType<typeof setTimeout> | undefined
let staleTimer: ReturnType<typeof setTimeout> | undefined
const savedStale = ref(false)

const dirty = computed(
  () =>
    theme.value !== auth.profile?.theme ||
    accent.value !== (auth.profile?.accent ?? null) ||
    diceColor.value !== (auth.profile?.dice_color ?? null) ||
    primaryColor.value !== (auth.profile?.primary_dice_color ?? null) ||
    notify.secret !== auth.profile?.notify_secret ||
    notify.journal !== auth.profile?.notify_journal ||
    notify.board !== auth.profile?.notify_board,
)

async function save() {
  if (!dirty.value) return
  saveState.value = 'saving'
  try {
    await auth.updateProfile({
      theme: theme.value,
      accent: accent.value,
      dice_color: diceColor.value,
      primary_dice_color: primaryColor.value,
      notify_secret: notify.secret,
      notify_journal: notify.journal,
      notify_board: notify.board,
    })
    applySaved()
    // A change made while saving goes out next.
    if (dirty.value) return queueSave()
    saveState.value = 'saved'
    savedStale.value = false
    clearTimeout(staleTimer)
    staleTimer = setTimeout(() => (savedStale.value = true), 30_000)
  } catch (err) {
    saveState.value = 'error'
    snackbar.error(err, 'Could not save your settings')
  }
}

function queueSave() {
  clearTimeout(timer)
  timer = setTimeout(save, 400)
}

watch([theme, accent, diceColor, primaryColor, notify], queueSave, { deep: true })

const saveText = computed(() => {
  if (saveState.value === 'saving') return 'Saving…'
  if (saveState.value === 'error') return 'Not saved'
  if (saveState.value === 'saved') return savedStale.value ? 'All changes saved' : 'Saved just now'
  return 'Changes save as you make them'
})

onBeforeUnmount(() => {
  clearTimeout(staleTimer)
  // Leaving before the pause ends still saves.
  if (timer && dirty.value) {
    clearTimeout(timer)
    void save()
  }
})

const toggles = [
  { key: 'secret', label: 'Secret messages sent to me' },
  { key: 'journal', label: 'Journal entries and party messages in my campaigns' },
  { key: 'board', label: 'Maps and images added to the board' },
] as const

/** A sample throw so the speed can be felt; it shows in the dice tray like any roll. */
function tryDice() {
  const dice = parseDice('2d8+1')
  if (dice) rollDice(dice)
}

// --- Section list that follows the scroll -----------------------------------------------------
const current = ref<string>(SECTIONS[0].id)
let raf = 0
// The section just gone to (a list link, `/settings#ai`) stays current while it's still near
// the top, even when the page ends before it can reach the top.
let pinned: string | null = null

function onScroll() {
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(() => {
    const line = layout.value === 'phone' ? 96 : 120
    if (pinned) {
      const top = document.getElementById(pinned)?.getBoundingClientRect().top ?? -1
      if (top > -40 && top < window.innerHeight / 2) {
        current.value = pinned
        return
      }
      pinned = null
    }
    const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4
    if (atEnd) {
      current.value = SECTIONS[SECTIONS.length - 1]!.id
      return
    }
    let at: string = SECTIONS[0].id
    for (const s of SECTIONS) {
      const el = document.getElementById(s.id)
      if (el && el.getBoundingClientRect().top <= line) at = s.id
    }
    current.value = at
  })
}

// The phone's chip row keeps the current section's chip in view.
const nav = ref<HTMLElement | null>(null)
watch(current, (id) => {
  if (layout.value !== 'phone' || !nav.value) return
  const chip = nav.value.querySelector<HTMLElement>(`[href="#${id}"]`)
  if (!chip) return
  const left = chip.offsetLeft - (nav.value.clientWidth - chip.offsetWidth) / 2
  nav.value.scrollTo({ left, behavior: 'smooth' })
})

function go(id: string) {
  const el = document.getElementById(id)
  if (!el) return
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  history.replaceState(history.state, '', `#${id}`)
  pinned = id
  current.value = id
  // Move focus to the section's heading, so keyboard users land where they went.
  const heading = el.querySelector<HTMLElement>('h2')
  if (heading) {
    heading.tabIndex = -1
    heading.focus({ preventScroll: true })
  }
}

onMounted(() => {
  window.addEventListener('scroll', onScroll, { passive: true })
  // Links from elsewhere (`/settings#ai`) land on their section once it has rendered.
  const hash = route.hash.slice(1)
  if (SECTIONS.some((s) => s.id === hash)) {
    pinned = hash
    current.value = hash
    setTimeout(() => document.getElementById(hash)?.scrollIntoView(), 300)
  }
  onScroll()
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  cancelAnimationFrame(raf)
})
</script>

<template>
  <div class="set" :class="`set--${layout}`">
    <AppBarSection>
      <span class="set__status" :class="`is-${saveState}`" role="status">
        {{ layout === 'phone' && saveState === 'idle' ? '' : saveText }}
        <button
          v-if="saveState === 'error'"
          type="button"
          class="btn btn--ghost btn--sm set__retry"
          @click="save"
        >
          Retry
        </button>
      </span>
    </AppBarSection>

    <div class="set__rail">
      <h1>Settings</h1>
      <nav ref="nav" aria-label="Settings sections" class="set__nav">
        <a
          v-for="s in SECTIONS"
          :key="s.id"
          :href="`#${s.id}`"
          class="set__sec"
          :aria-current="current === s.id ? 'location' : undefined"
          @click.prevent="go(s.id)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path :d="s.icon" />
          </svg>
          {{ s.name }}
        </a>
      </nav>
      <p v-if="auth.profile && layout !== 'phone'" class="set__who">
        Signed in as <b>@{{ auth.profile.handle }}</b> · Settings apply to all your heroes.
      </p>
    </div>

    <div class="set__body">
      <div id="appearance" class="set__group">
        <section class="panel" aria-labelledby="theme-h">
          <div class="set__head">
            <h2 id="theme-h">Theme</h2>
            <span>
              Four looks, the same screens. Every theme is dark at the page level; Cursed turns its
              panels to parchment.
            </span>
          </div>
          <div class="themes">
            <button
              v-for="t in THEMES"
              :key="t.id"
              type="button"
              class="tcard"
              :aria-pressed="theme === t.id"
              @click="pickTheme(t.id)"
            >
              <span class="tcard__stage" :data-theme="t.id" :style="themeVars(t.id)">
                <span class="tcard__panel">
                  <span class="tcard__name">Iriel</span>
                  <span class="tcard__row">
                    <span class="tcard__pill">Level up</span>
                    <span class="tcard__hp">21 / 30</span>
                  </span>
                </span>
              </span>
              <span class="tcard__foot">
                <b>{{ t.name }}</b>
                <span :class="{ 'tcard__tag--on': theme === t.id }">
                  {{ theme === t.id ? 'In use' : t.desc }}
                </span>
              </span>
            </button>
          </div>
        </section>

        <section class="panel" aria-labelledby="accent-h">
          <div class="set__head">
            <h2 id="accent-h">Accent</h2>
            <span
              >Your colour, not the app's. Each theme has a default; pick a preset or a hex.</span
            >
          </div>
          <SettingsColorPick
            v-model="accent"
            id="accent"
            label="Accent colour"
            :auto="{ name: 'Theme default', hex: meta.defaultAccent }"
            fallback="#C77DFF"
          />
          <p class="set__note">
            Buttons, level seals, health bars and highlights use it. Text on it switches to light or
            dark to stay readable.
          </p>
        </section>
      </div>

      <div id="dice" class="set__group">
        <section class="panel" aria-labelledby="dice-h">
          <h2 id="dice-h" class="set__h2">Dice and motion</h2>
          <div class="set__line">
            <span class="set__text">
              <b>Manual dice</b>
              <span
                >The app checks things off but rolls nothing; you roll at the table. For all your
                heroes.</span
              >
            </span>
            <UiSwitch
              :model-value="ownDice"
              label="Manual dice"
              hide-label
              :disabled="savingDice"
              @update:model-value="toggleOwnDice"
            />
          </div>
          <div class="set__line">
            <span class="set__text">
              <b>Dice animation</b>
              <span
                >Throw 3D dice when the app rolls for you. Applies right away, on this device.</span
              >
            </span>
            <UiSwitch
              :model-value="diceAnim.animate.value"
              label="Dice animation"
              hide-label
              @update:model-value="diceAnim.setAnimate"
            />
          </div>
          <div class="set__line set__line--col" :class="{ 'is-off': !diceAnim.animate.value }">
            <label for="dice-speed" class="set__text">
              <b>
                Speed <output for="dice-speed">{{ speedLabel(diceAnim.speed.value) }}</output>
              </b>
            </label>
            <div class="speed">
              <span aria-hidden="true">Slower</span>
              <input
                id="dice-speed"
                type="range"
                :min="DICE_SPEED.min"
                :max="DICE_SPEED.max"
                :step="DICE_SPEED.step"
                :value="diceAnim.speed.value"
                :disabled="!diceAnim.animate.value"
                :aria-valuetext="speedLabel(diceAnim.speed.value)"
                @input="diceAnim.setSpeed(Number(($event.target as HTMLInputElement).value))"
              />
              <span aria-hidden="true">Faster</span>
              <button
                type="button"
                class="btn btn--ghost btn--sm"
                :disabled="!diceAnim.animate.value || diceAnim.speed.value === DICE_SPEED.initial"
                @click="diceAnim.setSpeed(DICE_SPEED.initial)"
              >
                Reset
              </button>
              <button
                type="button"
                class="btn btn--ghost btn--sm"
                :disabled="!diceAnim.animate.value"
                @click="tryDice"
              >
                Try a roll
              </button>
            </div>
          </div>
        </section>

        <section class="panel" aria-labelledby="dicecol-h">
          <div class="set__head">
            <h2 id="dicecol-h">Dice colours</h2>
            <span class="dice-preview" aria-hidden="true">
              <span class="die" :style="{ background: primaryHex, color: onAccent(primaryHex) }"
                >8</span
              >
              <span class="die" :style="{ background: diceHex, color: onAccent(diceHex) }">20</span>
            </span>
          </div>
          <h3 class="set__h3">Your dice</h3>
          <SettingsColorPick
            v-model="diceColor"
            id="dice"
            label="Dice colour"
            :auto="{ name: 'My accent', hex: activeAccent }"
            fallback="#2E8B57"
          />
          <h3 class="set__h3">Primary Die</h3>
          <p class="set__note set__note--top">Nimble's Primary Die, thrown in its own colour.</p>
          <SettingsColorPick
            v-model="primaryColor"
            id="primary"
            label="Primary Die colour"
            :auto="{ name: 'Opposite', hex: primaryAuto }"
            fallback="#3FA7D6"
          />
        </section>
      </div>

      <section id="notifications" class="panel" aria-labelledby="notif-h">
        <h2 id="notif-h" class="set__h2">Notifications</h2>
        <div v-for="tg in toggles" :key="tg.key" class="set__line">
          <UiSwitch v-model="notify[tg.key]" :label="tg.label" class="set__switch" />
        </div>
      </section>

      <SettingsAiProviders />
      <SettingsNpcSuggestions />

      <section id="account" class="panel" aria-labelledby="account-h">
        <h2 id="account-h" class="set__h2">Account</h2>
        <div v-if="auth.profile" class="set__line">
          <span class="set__text">
            <b>{{ auth.profile.display_name }}</b>
            <span>@{{ auth.profile.handle }}</span>
          </span>
          <button type="button" class="btn btn--ghost" @click="signOut">Sign out</button>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped lang="scss">
.set {
  box-sizing: border-box;
  width: 100%;
  max-width: 1280px;
  margin: 0 auto;
  padding: 20px 20px 32px;
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}

// --- Bar status ---
.set__status {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--page-muted);
  white-space: nowrap;

  &.is-error {
    color: var(--danger-ink, var(--danger));
  }
}

.set__retry {
  min-height: 32px;
}

// --- Section list ---
.set__rail {
  position: sticky;
  top: 20px;

  h1 {
    margin: 0 0 12px 12px;
    font-family: var(--font-display);
    font-size: 22px;
    letter-spacing: var(--display-spacing, 0.06em);
  }
}

.set__nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.set__sec {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 42px;
  padding: 0 12px;
  border-radius: 9px;
  color: var(--page-soft);
  font-size: 14px;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;

  svg {
    flex: none;
    width: 17px;
    height: 17px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  &:hover {
    background: var(--accent-tint);
    color: var(--page-text);
  }

  &[aria-current] {
    background: var(--accent-tint);
    color: var(--accent-text);
    font-weight: 600;
  }
}

.set__who {
  margin: 16px 12px 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--page-muted);

  b {
    color: var(--page-soft);
  }
}

// --- Body ---
.set__body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;

  // The section list's links land a little below the top.
  > [id] {
    scroll-margin-top: 16px;
  }

  // A heading focused by the section list: the scroll shows where you are.
  :deep(h2[tabindex='-1']:focus) {
    outline: none;
  }
}

.set__group {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.set__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;
  margin-bottom: 12px;

  h2 {
    margin: 0;
    font-size: 17px;
  }

  > span:not(.dice-preview) {
    font-size: 12px;
    color: var(--panel-muted);
  }
}

.set__h2 {
  margin: 0 0 6px;
  font-size: 17px;
}

.set__h3 {
  margin: 16px 0 10px;
  font-family: var(--font-body);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--panel-muted);
}

.set__note {
  margin: 12px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--panel-muted);

  &--top {
    margin: -6px 0 10px;
  }
}

.set__line {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 0;
  border-top: 1px solid var(--panel-line);

  &:first-of-type {
    border-top: 0;
  }

  &--col {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }

  &.is-off {
    opacity: 0.6;
  }
}

.set__switch {
  flex: 1 1 0;
}

.set__text {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;

  b {
    font-size: 14px;
  }

  > span {
    font-size: 12px;
    line-height: 1.45;
    color: var(--panel-muted);
  }

  output {
    margin-left: 6px;
    color: var(--accent-text);
  }
}

.speed {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: var(--panel-muted);

  input[type='range'] {
    flex: 1 1 200px;
    min-width: 0;
    accent-color: var(--accent);
  }
}

.dice-preview {
  margin-left: auto;
  display: flex;
  gap: 6px;
}

.die {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 9px;
  font-weight: 700;
  font-size: 14px;
  box-shadow: inset 0 -3px 0 rgb(0 0 0 / 0.2);
}

// --- Theme cards: each previews its theme in that theme's own variables ---
.themes {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.tcard {
  display: flex;
  flex-direction: column;
  padding: 0;
  border: 1px solid var(--panel-line);
  border-radius: 12px;
  background: none;
  color: var(--panel-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  overflow: hidden;

  &[aria-pressed='true'] {
    border-color: var(--accent-text);
    box-shadow: 0 0 0 2px var(--accent-text);
  }

  &:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 3px;
  }
}

.tcard__stage {
  display: block;
  padding: 14px 13px;
  background: var(--page-bg);
  background-color: var(--page-base);
}

.tcard__panel {
  display: block;
  padding: 11px 12px;
  background: var(--panel-bg);
  border: 1px solid var(--panel-line);
  border-radius: min(var(--radius-panel), 22px);
}

.tcard__name {
  display: block;
  margin-bottom: 7px;
  font-family: var(--font-display);
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: var(--panel-text);
}

.tcard__row {
  display: flex;
  align-items: center;
  gap: 7px;
}

.tcard__pill {
  display: inline-block;
  padding: 3px 10px;
  border-radius: var(--radius-control);
  background: var(--accent);
  color: var(--on-accent);
  font: 700 10px var(--font-body);
}

.tcard__hp {
  font-size: 10px;
  color: var(--panel-muted);
}

.tcard__foot {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 9px 12px 11px;
  border-top: 1px solid var(--panel-line);

  b {
    font-size: 13px;
  }

  span {
    font-size: 11px;
    color: var(--panel-muted);
  }

  .tcard__tag--on {
    color: var(--accent-text);
    font-weight: 600;
  }
}

// --- Tablet: a narrower list, theme previews 2×2 (SettingsTablet) ---
.set--tablet {
  grid-template-columns: 200px minmax(0, 1fr);
  padding: 16px 16px 28px;

  .themes {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

// --- Phone: the list becomes a sticky chip row over one column (our call; no artboard) ---
.set--phone {
  grid-template-columns: minmax(0, 1fr);
  padding: 0 12px 24px;
  gap: 12px;

  .set__rail {
    top: 0;
    z-index: 5;
    margin: 0 -12px;
    padding: 12px 12px 8px;
    background: var(--page-base);
    border-bottom: 1px solid var(--line);

    h1 {
      margin: 0 0 8px;
      font-size: 20px;
    }
  }

  .set__nav {
    flex-direction: row;
    gap: 6px;
    overflow-x: auto;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }
  }

  .set__sec {
    flex: none;
    min-height: 44px;
    padding: 0 14px;
    border-radius: 999px;
    border: 1px solid var(--line);

    svg {
      display: none;
    }

    &[aria-current] {
      border-color: var(--accent-text);
    }
  }

  .set__body > [id] {
    scroll-margin-top: 128px;
  }

  .themes {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
}

// Touch: 44px targets.
.set--tablet,
.set--phone {
  :deep(.btn) {
    min-height: 44px;
  }
}
</style>
