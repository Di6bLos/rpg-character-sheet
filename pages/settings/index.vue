<script setup lang="ts">
import { complementOf, isHex, onAccent } from '~/utils/contrast'
import { parseDice, rollDice } from '~/utils/dice'
import { DICE_SPEED, speedLabel } from '~/composables/useDiceAnimation'
import { ACCENTS, THEMES, accentName, accentVars, themeMeta, type ThemeId } from '~/utils/themes'

definePageMeta({ middleware: 'auth' })
useHead({ title: 'Settings · Lantern' })

const auth = useAuthStore()
const snackbar = useSnackbarStore()
const { applySaved } = useTheme()
const diceAnim = useDiceAnimation()

/** A sample throw so the speed can be felt; it shows in the dice tray like any roll. */
function tryDice() {
  const dice = parseDice('2d8+1')
  if (dice) rollDice(dice)
}

const theme = ref<ThemeId>(themeMeta(auth.profile?.theme).id)
// null = follow the theme's default accent
const accent = ref<string | null>(auth.profile?.accent ?? null)
const customText = ref(
  accent.value && !ACCENTS.some((a) => a.hex === accent.value) ? accent.value : '#C77DFF',
)
// null = the dice follow the accent
const diceColor = ref<string | null>(auth.profile?.dice_color ?? null)
const diceText = ref(
  diceColor.value && !ACCENTS.some((a) => a.hex === diceColor.value) ? diceColor.value : '#2E8B57',
)
// null = the Primary Die takes the colour across from the dice
const primaryColor = ref<string | null>(auth.profile?.primary_dice_color ?? null)
const primaryText = ref(
  primaryColor.value && !ACCENTS.some((a) => a.hex === primaryColor.value)
    ? primaryColor.value
    : '#3FA7D6',
)
const notify = reactive({
  secret: auth.profile?.notify_secret ?? true,
  journal: auth.profile?.notify_journal ?? true,
  board: auth.profile?.notify_board ?? false,
})
const saving = ref(false)
const saved = ref(false)

const meta = computed(() => themeMeta(theme.value))
const activeAccent = computed(() => accent.value ?? meta.value.defaultAccent)
const customHex = computed(() => (isHex(customText.value) ? customText.value : '#C77DFF'))
const isCustom = computed(
  () => accent.value !== null && !ACCENTS.some((a) => a.hex === accent.value),
)
const previewVars = computed(() => accentVars(theme.value, activeAccent.value))
const diceCustomHex = computed(() => (isHex(diceText.value) ? diceText.value : '#2E8B57'))
const diceCustom = computed(
  () => diceColor.value !== null && !ACCENTS.some((a) => a.hex === diceColor.value),
)
const diceHex = computed(() => diceColor.value ?? activeAccent.value)
const primaryAuto = computed(() => complementOf(diceHex.value))
const primaryCustomHex = computed(() => (isHex(primaryText.value) ? primaryText.value : '#3FA7D6'))
const primaryCustom = computed(
  () => primaryColor.value !== null && !ACCENTS.some((a) => a.hex === primaryColor.value),
)
const primaryHex = computed(() => primaryColor.value ?? primaryAuto.value)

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

watch([theme, accent, diceColor, primaryColor, notify], () => (saved.value = false), { deep: true })

function pickTheme(id: ThemeId) {
  theme.value = id
  // Presets belong to a theme's mood; a custom colour follows the player.
  if (!isCustom.value) accent.value = null
}

function onPicker(event: Event) {
  customText.value = (event.target as HTMLInputElement).value.toUpperCase()
  accent.value = customText.value
}

function onHexInput(event: Event) {
  let value = (event.target as HTMLInputElement).value.trim()
  if (value && value[0] !== '#') value = '#' + value
  customText.value = value
  if (isHex(value)) accent.value = value.toUpperCase()
}

function onDicePicker(event: Event) {
  diceText.value = (event.target as HTMLInputElement).value.toUpperCase()
  diceColor.value = diceText.value
}

function onDiceHex(event: Event) {
  let value = (event.target as HTMLInputElement).value.trim()
  if (value && value[0] !== '#') value = '#' + value
  diceText.value = value
  if (isHex(value)) diceColor.value = value.toUpperCase()
}

function onPrimaryPicker(event: Event) {
  primaryText.value = (event.target as HTMLInputElement).value.toUpperCase()
  primaryColor.value = primaryText.value
}

function onPrimaryHex(event: Event) {
  let value = (event.target as HTMLInputElement).value.trim()
  if (value && value[0] !== '#') value = '#' + value
  primaryText.value = value
  if (isHex(value)) primaryColor.value = value.toUpperCase()
}

async function save() {
  saving.value = true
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
    saved.value = true
    snackbar.show('Your look is saved')
  } catch (err) {
    snackbar.error(err, 'Could not save your settings')
  } finally {
    saving.value = false
  }
}

const toggles = [
  { key: 'secret', label: 'Secret messages sent to me' },
  { key: 'journal', label: 'Journal entries and party messages in my campaigns' },
  { key: 'board', label: 'Maps and images added to the board' },
] as const
</script>

<template>
  <div class="page">
    <header class="page-head">
      <div>
        <h1>Settings</h1>
        <p>Your look follows you to every screen. Other players keep their own.</p>
      </div>
      <div class="row">
        <button
          type="button"
          class="btn btn--ghost"
          :disabled="accent === null"
          @click="accent = null"
        >
          Reset to theme default
        </button>
        <button type="button" class="btn" :disabled="saving || !dirty" @click="save">
          {{ saving ? 'Saving…' : saved && !dirty ? 'Saved' : 'Save changes' }}
        </button>
      </div>
    </header>

    <div class="settings">
      <div class="stack settings__main">
        <section class="panel" aria-labelledby="theme-h">
          <div class="panel-title">
            <h2 id="theme-h">Theme</h2>
            <span class="small muted">Changes fonts, textures and surfaces.</span>
          </div>
          <div class="themes">
            <button
              v-for="t in THEMES"
              :key="t.id"
              type="button"
              class="theme-card"
              :aria-pressed="theme === t.id"
              @click="pickTheme(t.id)"
            >
              <span
                class="theme-card__swatch"
                :style="{ background: t.swatchBg, color: t.swatchText, fontFamily: t.display }"
              >
                Aa
                <i :style="{ background: t.defaultAccent }" />
              </span>
              <span class="theme-card__name">{{ t.name }}</span>
              <span class="small muted">{{ t.desc }}</span>
            </button>
          </div>
        </section>

        <section class="panel" aria-labelledby="accent-h">
          <div class="panel-title">
            <h2 id="accent-h">Accent colour</h2>
            <span class="small muted">
              Used for buttons, level seals, health bars and highlights.
            </span>
          </div>
          <div class="swatches" role="radiogroup" aria-labelledby="accent-h">
            <button
              v-for="sw in ACCENTS"
              :key="sw.id"
              type="button"
              role="radio"
              class="swatch"
              :aria-checked="accent === sw.hex"
              @click="accent = sw.hex"
            >
              <span class="swatch__dot" :style="{ background: sw.hex }" />
              <span class="swatch__text">
                <strong>{{ sw.name }}</strong>
                <span class="small muted">{{ sw.hex }}</span>
              </span>
            </button>
          </div>

          <div class="custom" :class="{ 'is-on': isCustom }">
            <div class="grow">
              <h3>Custom colour</h3>
              <p class="small muted">
                Pick any colour. Text on it switches to light or dark to stay readable.
              </p>
            </div>
            <input
              type="color"
              class="custom__picker"
              aria-label="Custom accent colour"
              :value="customHex"
              @input="onPicker"
            />
            <div class="field custom__hex">
              <label for="accent-hex">Hex</label>
              <input
                id="accent-hex"
                class="input"
                type="text"
                maxlength="7"
                spellcheck="false"
                :value="customText"
                @input="onHexInput"
              />
            </div>
            <button
              type="button"
              class="btn btn--ghost"
              :aria-pressed="isCustom"
              @click="accent = customHex.toUpperCase()"
            >
              {{ isCustom ? 'Using custom' : 'Use custom' }}
            </button>
          </div>
        </section>

        <section class="panel" aria-labelledby="dice-anim-h">
          <div class="panel-title">
            <h2 id="dice-anim-h">Dice animation</h2>
            <span class="small muted">Applies right away, on this device.</span>
          </div>
          <UiSwitch
            :model-value="diceAnim.animate.value"
            label="Throw 3D dice when the app rolls for you"
            @update:model-value="diceAnim.setAnimate"
          />
          <div class="field dice-speed" :class="{ 'is-off': !diceAnim.animate.value }">
            <label for="dice-speed">
              Speed <output for="dice-speed">{{ speedLabel(diceAnim.speed.value) }}</output>
            </label>
            <div class="dice-speed__row">
              <span class="small muted" aria-hidden="true">Slower</span>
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
              <span class="small muted" aria-hidden="true">Faster</span>
              <button
                type="button"
                class="btn btn--ghost btn--sm"
                :disabled="!diceAnim.animate.value || diceAnim.speed.value === DICE_SPEED.initial"
                @click="diceAnim.setSpeed(DICE_SPEED.initial)"
              >
                Reset
              </button>
            </div>
            <button
              type="button"
              class="btn btn--ghost btn--sm dice-speed__try"
              :disabled="!diceAnim.animate.value"
              @click="tryDice"
            >
              Try a roll
            </button>
          </div>
        </section>

        <section class="panel" aria-labelledby="dice-h">
          <div class="panel-title">
            <h2 id="dice-h">Dice colour</h2>
            <span class="small muted">The 3D dice thrown when the app rolls for you.</span>
          </div>
          <div class="swatches" role="radiogroup" aria-labelledby="dice-h">
            <button
              type="button"
              role="radio"
              class="swatch"
              :aria-checked="diceColor === null"
              @click="diceColor = null"
            >
              <span class="swatch__dot" :style="{ background: activeAccent }" />
              <span class="swatch__text">
                <strong>Match my accent</strong>
                <span class="small muted">{{ activeAccent }}</span>
              </span>
            </button>
            <button
              v-for="sw in ACCENTS"
              :key="sw.id"
              type="button"
              role="radio"
              class="swatch"
              :aria-checked="diceColor === sw.hex"
              @click="diceColor = sw.hex"
            >
              <span class="swatch__dot" :style="{ background: sw.hex }" />
              <span class="swatch__text">
                <strong>{{ sw.name }}</strong>
                <span class="small muted">{{ sw.hex }}</span>
              </span>
            </button>
          </div>

          <div class="custom" :class="{ 'is-on': diceCustom }">
            <span
              class="die-preview"
              :style="{ background: diceHex, color: onAccent(diceHex) }"
              aria-hidden="true"
              >20</span
            >
            <div class="grow">
              <h3>Custom colour</h3>
              <p class="small muted">The numbers switch to light or dark to stay readable.</p>
            </div>
            <input
              type="color"
              class="custom__picker"
              aria-label="Custom dice colour"
              :value="diceCustomHex"
              @input="onDicePicker"
            />
            <div class="field custom__hex">
              <label for="dice-hex">Hex</label>
              <input
                id="dice-hex"
                class="input"
                type="text"
                maxlength="7"
                spellcheck="false"
                :value="diceText"
                @input="onDiceHex"
              />
            </div>
            <button
              type="button"
              class="btn btn--ghost"
              :aria-pressed="diceCustom"
              @click="diceColor = diceCustomHex.toUpperCase()"
            >
              {{ diceCustom ? 'Using custom' : 'Use custom' }}
            </button>
          </div>
        </section>

        <section class="panel" aria-labelledby="primary-h">
          <div class="panel-title">
            <h2 id="primary-h">Primary Die colour</h2>
            <span class="small muted">Nimble's Primary Die, thrown in its own colour.</span>
          </div>
          <div class="swatches" role="radiogroup" aria-labelledby="primary-h">
            <button
              type="button"
              role="radio"
              class="swatch"
              :aria-checked="primaryColor === null"
              @click="primaryColor = null"
            >
              <span class="swatch__dot" :style="{ background: primaryAuto }" />
              <span class="swatch__text">
                <strong>Opposite of my dice</strong>
                <span class="small muted">{{ primaryAuto }}</span>
              </span>
            </button>
            <button
              v-for="sw in ACCENTS"
              :key="sw.id"
              type="button"
              role="radio"
              class="swatch"
              :aria-checked="primaryColor === sw.hex"
              @click="primaryColor = sw.hex"
            >
              <span class="swatch__dot" :style="{ background: sw.hex }" />
              <span class="swatch__text">
                <strong>{{ sw.name }}</strong>
                <span class="small muted">{{ sw.hex }}</span>
              </span>
            </button>
          </div>

          <div class="custom" :class="{ 'is-on': primaryCustom }">
            <span class="primary-preview" aria-hidden="true">
              <span
                class="die-preview"
                :style="{ background: primaryHex, color: onAccent(primaryHex) }"
                >8</span
              >
              <span class="die-preview" :style="{ background: diceHex, color: onAccent(diceHex) }"
                >5</span
              >
            </span>
            <div class="grow">
              <h3>Custom colour</h3>
              <p class="small muted">Beside your dice, as it lands in the tray.</p>
            </div>
            <input
              type="color"
              class="custom__picker"
              aria-label="Custom Primary Die colour"
              :value="primaryCustomHex"
              @input="onPrimaryPicker"
            />
            <div class="field custom__hex">
              <label for="primary-hex">Hex</label>
              <input
                id="primary-hex"
                class="input"
                type="text"
                maxlength="7"
                spellcheck="false"
                :value="primaryText"
                @input="onPrimaryHex"
              />
            </div>
            <button
              type="button"
              class="btn btn--ghost"
              :aria-pressed="primaryCustom"
              @click="primaryColor = primaryCustomHex.toUpperCase()"
            >
              {{ primaryCustom ? 'Using custom' : 'Use custom' }}
            </button>
          </div>
        </section>

        <section class="panel" aria-labelledby="notif-h">
          <div class="panel-title">
            <h2 id="notif-h">Notifications</h2>
          </div>
          <UiSwitch
            v-for="tg in toggles"
            :key="tg.key"
            v-model="notify[tg.key]"
            :label="tg.label"
          />
        </section>

        <SettingsAiProviders />
        <SettingsNpcSuggestions />
      </div>

      <aside class="settings__preview" aria-label="Live preview">
        <div class="eyebrow">Live preview</div>
        <div class="preview" :data-theme="theme" :style="previewVars">
          <div class="panel preview__card">
            <div class="row">
              <div class="seal"><strong>5</strong><span>lvl</span></div>
              <div>
                <div class="preview__name">Thessaly Vane</div>
                <div class="small muted">Half-Elf Ranger</div>
              </div>
            </div>
            <div>
              <div class="row preview__hp">
                <span class="small muted">Hit points</span>
                <strong>38 / 44</strong>
              </div>
              <div class="bar"><span style="width: 86%" /></div>
            </div>
            <div class="row">
              <span class="btn btn--sm">Level up</span>
              <span class="btn btn--ghost btn--sm">Roll 1d8+4</span>
            </div>
            <p class="preview__msg"><strong>Mara (GM):</strong> The vault doors groan open.</p>
          </div>
        </div>
        <p class="small muted">
          Theme: <strong>{{ meta.name }}</strong> · Accent:
          <strong>{{ accentName(accent) }}</strong>
        </p>
      </aside>
    </div>
  </div>
</template>

<style scoped lang="scss">
.die-preview {
  flex: none;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  font-weight: 700;
  font-size: 16px;
  box-shadow: inset 0 -3px 0 rgb(0 0 0 / 0.2);
}

.primary-preview {
  flex: none;
  display: flex;
  gap: 6px;
}

.settings {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(280px, 360px);
  gap: 24px;
  align-items: start;
}

.settings__preview {
  position: sticky;
  top: 24px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.themes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
}

.theme-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px;
  text-align: left;
  background: transparent;
  border: 1px solid var(--line);
  border-radius: min(var(--radius-panel), 14px);

  &[aria-pressed='true'] {
    border: 2px solid var(--accent-text);
    padding: 9px;
    box-shadow: 0 0 0 3px var(--accent-tint);
  }
}

.theme-card__swatch {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 84px;
  margin-bottom: 6px;
  font-size: 30px;
  border-radius: 6px;
  overflow: hidden;

  i {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 6px;
  }
}

.theme-card__name {
  font-weight: 600;
}

.swatches {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 10px;
}

.swatch {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
  padding: 8px 12px;
  text-align: left;
  background: transparent;
  border: 1px solid var(--line);
  border-radius: min(var(--radius-control), 12px);

  &[aria-checked='true'] {
    border: 2px solid var(--accent-text);
    padding: 7px 11px;
    box-shadow: 0 0 0 3px var(--accent-tint);
  }
}

.swatch__dot {
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.25);
}

.swatch__text {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}

.dice-speed {
  margin-top: 14px;

  label {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  output {
    font-weight: 700;
    color: var(--page-text);
  }

  &.is-off {
    opacity: 0.6;
  }
}

.dice-speed__row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;

  input[type='range'] {
    flex: 1 1 200px;
    min-width: 0;
    accent-color: var(--accent);
  }
}

.dice-speed__try {
  align-self: flex-start;
  margin-top: 8px;
}

.custom {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 16px;
  margin-top: 20px;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: min(var(--radius-panel), 14px);

  &.is-on {
    border-color: var(--accent-text);
    box-shadow: 0 0 0 3px var(--accent-tint);
  }

  h3 {
    font-size: 16px;
  }
}

.custom__picker {
  width: 56px;
  height: 44px;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: none;
  cursor: pointer;
}

.custom__hex {
  width: 120px;
}

.preview {
  padding: 20px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--page-bg);
  background-color: var(--page-base);
  color: var(--page-text);
  font-family: var(--font-body);
}

.preview__card {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 18px;
}

.preview__name {
  font-family: var(--font-heading);
  font-size: 20px;
  font-weight: 600;
}

.preview__hp {
  justify-content: space-between;
  margin-bottom: 6px;
}

.preview__msg {
  font-size: 14px;
  padding: 10px 12px;
  background: var(--accent-tint);
  border-left: 3px solid var(--accent);
}

.seal {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--on-accent);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  line-height: 1;

  strong {
    font-family: var(--font-heading);
    font-size: 22px;
  }

  span {
    font-size: 10px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
}

.bar {
  height: 10px;
  background: var(--track);
  border-radius: 999px;
  overflow: hidden;

  span {
    display: block;
    height: 100%;
    background: var(--accent);
  }
}

@media (max-width: 900px) {
  .settings {
    grid-template-columns: 1fr;
  }

  .settings__preview {
    position: static;
  }
}
</style>
