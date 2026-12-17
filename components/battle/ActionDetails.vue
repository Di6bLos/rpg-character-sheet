<script setup lang="ts">
// An action's details on touch, opened by a tap on its tile (a tap never uses it): the
// name, kind and tier line, costs, the rules text (a weapon's properties with their rules on a
// tap, SheetRuleList; KEY as the hero's number, NimbleRulesText), a Nimble tile's "Upgraded by"
// (NimbleModifiers), why it is unavailable, its upcast stepper (a 5e spell: how to cast it),
// its toggles (BattleGrips: 5e grips, Sneak Attack and riders; Nimble's +1d4, a target
// status), the readied Mana Dice (BattleManaDice) and a mishap it risks, then its picks (Opportunity Attack, Help, a Nimble spell's other costs) or one big
// button that uses it. A 5e tile shows its cost ("Bonus Action") and its odds line; a Nimble
// attack its damage through the target's armor (SheetDmg), and a Nimble tile what it spends
// with how much is left (mana, the class resource, shadow minions). On a phone it is a bottom sheet
// (UiDialog, closed by Escape, the backdrop or a swipe down); elsewhere a popover under the
// tile, which desktop opens from the tile's corner button. Using the action closes it. The tile is read live,
// so an action that becomes unavailable while open disables the button.
import type { BattleChoice, BattleTile } from '~/composables/useBattleActions'
import { guarded, oddsLine, tileButton, tileSub } from '~/utils/battleActions'

const props = defineProps<{
  action: BattleTile
  anchor: HTMLElement | null
  mode: 'sheet' | 'popover'
  readonly?: boolean
}>()
const open = defineModel<boolean>({ required: true })

const a = computed(() => props.action)
const button = computed(() => tileButton(a.value))
const sub = computed(() => tileSub(a.value))
const odds = computed(() => a.value.oddsText ?? oddsLine(a.value.odds))
const facts = computed(() =>
  [
    a.value.dice ? { value: a.value.dice, label: 'Damage' } : null,
    a.value.cost
      ? { value: a.value.cost, label: 'Cost' }
      : a.value.actions === 0
        ? { value: 'No action', label: 'Cost' }
        : { value: String(a.value.actions), label: a.value.actions === 1 ? 'Action' : 'Actions' },
    a.value.mana ? { value: String(a.value.mana), label: 'Mana' } : null,
    a.value.pool
      ? { value: `${a.value.pool.left}/${a.value.pool.max}`, label: `${a.value.pool.label} left` }
      : null,
  ].filter((f) => f !== null),
)

function close() {
  open.value = false
}

function use() {
  if (props.readonly || button.value.disabled) return
  guarded(a.value)
  close()
}

function pick(choice: BattleChoice) {
  if (props.readonly || a.value.unavailable !== '' || choice.unavailable !== '') return
  choice.use()
  close()
}

// Swipe down on the sheet closes it, unless its content is scrolled (then the finger
// scrolls it back up first).
const body = ref<HTMLElement | null>(null)
const SWIPE_PX = 80
let startY: number | null = null

function onTouchStart(event: TouchEvent) {
  const scroller = body.value?.closest('.dialog__scroll')
  startY = scroller && scroller.scrollTop > 0 ? null : (event.touches[0]?.clientY ?? null)
}

function onTouchEnd(event: TouchEvent) {
  const end = event.changedTouches[0]?.clientY
  if (startY !== null && end !== undefined && end - startY > SWIPE_PX) close()
  startY = null
}

// One body, two frames: the sheet (UiDialog, which titles it) or the popover.
const UiDialog = resolveComponent('UiDialog')
const ActionPop = resolveComponent('BattleActionPop')
const sheet = computed(() => props.mode === 'sheet')
const frame = computed(() => (sheet.value ? UiDialog : ActionPop))
const frameProps = computed(() =>
  sheet.value
    ? { sheet: true, width: '420px', title: a.value.name }
    : { anchor: props.anchor, label: a.value.name },
)
const swipe = computed(() =>
  sheet.value ? { touchstart: onTouchStart, touchend: onTouchEnd } : {},
)
</script>

<template>
  <component :is="frame" v-bind="frameProps" v-model="open" v-on="swipe">
    <div ref="body" class="det" :class="{ 'det--pop': !sheet }">
      <h3 v-if="!sheet" class="det__name">{{ a.name }}</h3>
      <p v-if="sub" class="det__sub">{{ sub }}</p>
      <dl class="det__facts">
        <div v-for="f in facts" :key="f.label" class="det__fact">
          <dt>{{ f.label }}</dt>
          <dd v-if="f.label === 'Damage' && a.armorDice">
            <SheetDmg :dmg="f.value" :armor-dmg="a.armorDice" :why="a.armorWhy" />
          </dd>
          <dd v-else>{{ f.value }}</dd>
        </div>
      </dl>
      <p v-if="a.ruleParts?.length" class="det__desc"><SheetRuleList :parts="a.ruleParts" /></p>
      <p v-else-if="a.desc" class="det__desc">
        <NimbleRulesText :text="a.desc" :key-value="a.keyValue" />
      </p>
      <NimbleModifiers
        v-if="a.upgrades"
        :target="a.upgrades.target"
        :summon="a.upgrades.summon"
        :weapon="a.upgrades.weapon"
        :kind="a.upgrades.kind"
      />
      <NimbleMishap v-if="a.mishap" :name="a.mishap.name" :text="a.mishap.text" />
      <p v-if="button.reason" class="det__why" role="status">{{ button.reason }}</p>
      <BattleManaDice v-if="a.manaDice" :dice="a.manaDice" :disabled="readonly" />

      <BattleCastWith
        v-if="a.castWith && a.castWith.options.length > 1"
        class="det__upcast"
        :name="a.name"
        :cast-with="a.castWith"
        :disabled="readonly"
      />
      <NimbleUpcast
        v-else-if="a.upcast"
        class="det__upcast"
        :name="a.name"
        :tier="a.tier ?? 0"
        :at="a.upcast.at"
        :max="a.upcast.max"
        :price="a.mana ? `${a.mana} mana` : undefined"
        :disabled="readonly"
        @set="a.upcast.set"
      />
      <label v-if="a.amount" class="det__amount">
        <span>{{ a.amount.label ?? 'Amount to spend' }}</span>
        <input
          class="input"
          type="number"
          inputmode="numeric"
          :min="a.amount.min ?? 1"
          step="1"
          :max="a.amount.max"
          :value="a.amount.at"
          :disabled="readonly"
          @input="a.amount.set(Number(($event.target as HTMLInputElement).value))"
        />
        <small>of {{ a.amount.max }}</small>
      </label>
      <BattleGrips v-if="a.grips?.length" :name="a.name" :grips="a.grips" :disabled="readonly" />
      <div v-if="a.choices" class="det__picks" role="group" :aria-label="`Choose for ${a.name}`">
        <button
          v-for="c in a.choices"
          :key="c.key"
          type="button"
          class="det__pick"
          :aria-disabled="readonly || a.unavailable !== '' || c.unavailable !== '' || undefined"
          @click="pick(c)"
        >
          <span>{{ c.label }}</span>
          <small v-if="c.mishap" class="det__mishap"
            >Mishap · {{ c.mishap.name }}: {{ c.mishap.text }}</small
          >
          <small v-if="a.unavailable || c.unavailable">{{ a.unavailable || c.unavailable }}</small>
        </button>
      </div>
      <template v-else>
        <button
          type="button"
          class="btn btn--block det__use"
          :disabled="readonly || button.disabled"
          @click="use"
        >
          {{ button.label }}
        </button>
      </template>
      <p v-if="odds" class="det__odds" :class="{ 'det__odds--adv': a.odds && !a.odds.rushed }">
        {{ odds }}
      </p>
      <p class="det__note">Posts to party chat</p>
    </div>
  </component>
</template>

<style scoped lang="scss">
.det {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.det--pop {
  width: min(300px, calc(100vw - 48px));
  max-height: min(70vh, 560px);
  overflow-y: auto;
  padding: 4px;
}

.det__name {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
}

.det__sub {
  margin: 0;
  font-size: 12.5px;
  color: var(--page-muted);
}

.det__facts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0;
}

.det__fact {
  flex: 1 1 0;
  min-width: 76px;
  display: flex;
  flex-direction: column-reverse;
  align-items: center;
  gap: 2px;
  padding: 6px 4px;
  border: 1px solid var(--line);
  border-radius: min(var(--radius-control), 8px);
  background: var(--inset);

  dt {
    font-size: 11px;
    color: var(--page-muted);
  }

  dd {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
}

.det__desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  white-space: pre-line;
}

.det__why {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: color-mix(in srgb, var(--warn-text) 55%, var(--page-text));
}

.det__amount {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;

  .input {
    width: 88px;
    min-height: 44px;
  }

  small {
    color: var(--page-muted);
  }
}

.det__picks {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.det__pick {
  min-height: 44px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  padding: 8px 12px;
  border: 1px solid var(--line-strong);
  border-radius: min(var(--radius-control), 8px);
  background: var(--inset);
  color: var(--page-text);
  font: inherit;
  font-size: 14px;
  text-align: left;

  &:hover,
  &:focus-visible {
    border-color: var(--accent);
  }

  &[aria-disabled='true'] {
    opacity: 0.55;
    cursor: not-allowed;
  }

  small {
    font-size: 11.5px;
    color: var(--page-muted);
  }

  .det__mishap {
    color: var(--danger, #e2735f);
  }
}

// The stepper's buttons are touch targets here.
.det__upcast :deep(.step) {
  min-width: 44px;
  min-height: 44px;
}

.det__use {
  min-height: 48px;
  width: 100%;
  justify-content: center;
  padding-block: 8px;
  white-space: normal;
  text-align: center;
}

.det__odds {
  margin: 0;
  text-align: center;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--danger-text);

  &--adv {
    color: var(--accent-text);
  }
}

.det__note {
  margin: 0;
  text-align: center;
  font-size: 12px;
  color: var(--page-muted);
}
</style>
