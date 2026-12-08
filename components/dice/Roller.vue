<script setup lang="ts">
// The free dice roller: die buttons that build an expression ("2d6 + 1d4"), the expression
// itself to type into, Advantage / Disadvantage (on every die, `oddsPlan`: a lone die rolls
// two and keeps one, d20s keep one, other dice roll one more and keep their count; each click
// more stacks one level, a die more, and the other chip takes a level off first; picked with
// no dice written, it adds a d20; Clear resets the odds and × the dice and the odds; the chips
// are `DiceOdds`, flowing inline with Skills and Post), and Roll. The
// dice show in the tray (shared with the table on the battle board, as every player roll is);
// with `chat`, "Post to party chat" sends the result line as a chat message, and while the
// viewer plays a hero a Skills button opens the skill checks modal (`useBattleSkills`), which
// starts with the roller's Advantage / Disadvantage. On the battle
// board's left column (`DicePanel`) and in the dice button's popover (`DiceButton`).
import { freeRoll, freeText, parseFreeRoll, withD20, type FreeExpr } from '~/utils/freeRoll'

const props = defineProps<{
  /** Inside a campaign board: offer "Post to party chat". */
  chat?: boolean
  /** The Skills button without a chat (the solo battle screen). */
  skills?: boolean
}>()

const DICE = [4, 6, 8, 10, 12, 20, 100]

const uid = useId()
const board = props.chat ? useBoardChat() : null
// On a board where the viewer plays a hero: the Skills button opens the skill checks modal.
const skills = props.chat || props.skills ? useBattleSkills() : null
const text = ref('')
/** −2: 2× advantage; +1: disadvantage. */
const odds = ref(0)
const post = ref(false)
const last = ref('')

const expr = computed(() => parseFreeRoll(text.value))
const invalid = computed(() => !!text.value.trim() && !expr.value)

/** A die button adds one die of that size: "1d6" → "2d6", "1d8" → "1d8 + 1d6". */
function addDie(sides: number) {
  const now: FreeExpr = expr.value ?? { groups: [], mod: 0 }
  const same = now.groups.find((g) => g.sides === sides && g.sign > 0)
  const groups = same
    ? now.groups.map((g) => (g === same ? { ...g, count: g.count + 1 } : g))
    : [...now.groups, { sign: 1 as const, count: 1, sides }]
  if (groups.reduce((n, g) => n + g.count, 0) > 100) return
  text.value = freeText({ groups, mod: now.mod })
}

// Advantage or Disadvantage picked with no dice written adds a d20.
watch(odds, (v) => {
  if (v && !expr.value && !invalid.value) text.value = freeText(withD20(expr.value))
})

function roll() {
  const e = expr.value
  if (!e) return
  const out = freeRoll(e, odds.value)
  last.value = out.line
  if (post.value && board) void board.send(`rolled ${out.line}`, 'party')
}

/** The skill checks modal, starting with this roller's Advantage / Disadvantage. */
function openSkills() {
  if (!skills) return
  skills.odds.value = odds.value
  skills.open.value = true
}

/** × : the dice and the advantage or disadvantage both go. */
function clear() {
  text.value = ''
  odds.value = 0
}
</script>

<template>
  <div class="roller">
    <div class="roller__dice" role="group" aria-label="Add a die">
      <button
        v-for="d in DICE"
        :key="d"
        type="button"
        class="chip roller__die"
        :aria-label="`Add a d${d}`"
        @click="addDie(d)"
      >
        d{{ d }}
      </button>
    </div>
    <div class="roller__row">
      <label class="sr-only" :for="`${uid}-x`">Dice to roll</label>
      <input
        :id="`${uid}-x`"
        v-model="text"
        class="input roller__expr"
        type="text"
        inputmode="text"
        autocomplete="off"
        spellcheck="false"
        placeholder="2d6+3"
        :aria-invalid="invalid"
        :aria-describedby="invalid ? `${uid}-err` : undefined"
        @keydown.enter.prevent="roll"
      />
      <button
        v-if="text || odds"
        type="button"
        class="btn btn--ghost btn--sm btn--icon"
        aria-label="Clear the dice and the advantage or disadvantage"
        @click="clear"
      >
        ×
      </button>
      <button type="button" class="btn btn--sm" :disabled="!expr" @click="roll">Roll</button>
    </div>
    <p v-if="invalid" :id="`${uid}-err`" class="roller__err">
      Write dice like 2d6+3 or 1d8 + 2d6 (up to 100 dice).
    </p>
    <div class="roller__row roller__opts">
      <DiceOdds
        v-model="odds"
        class="roller__odds"
        adv-title="Keep the highest: other dice roll one more and drop the lowest, d20s keep one. Click again for a die more; × clears"
        dis-title="Keep the lowest: other dice roll one more and drop the highest, d20s keep one. Click again for a die more; × clears"
      />
      <button
        v-if="skills?.available.value"
        type="button"
        class="btn btn--ghost btn--sm"
        aria-haspopup="dialog"
        @click="openSkills"
      >
        Skills
      </button>
      <label v-if="chat" class="roller__post">
        <input v-model="post" type="checkbox" />
        Post to party chat
      </label>
    </div>
    <p v-if="last" class="roller__last" role="status">{{ last }}</p>
  </div>
</template>

<style scoped lang="scss">
.roller {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.roller__dice {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(46px, 1fr));
  gap: 4px;
}

.roller__die {
  justify-content: center;
  min-height: 32px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.roller__row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.roller__expr {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 34px;
  padding: 4px 10px;
  font-variant-numeric: tabular-nums;

  &[aria-invalid='true'] {
    border-color: var(--danger);
  }
}

.roller__err {
  margin: 0;
  font-size: 12px;
  color: var(--danger-ink, var(--danger));
}

.roller__opts {
  flex-wrap: wrap;
}

// The chips and their Clear flow with Skills and Post: in a narrow column Clear wraps beside
// Skills rather than onto a line of its own.
.roller__opts .roller__odds {
  display: contents;
}

.roller__post {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--page-soft);
}

.roller__last {
  margin: 0;
  font-size: 13px;
  color: var(--page-soft);
  overflow-wrap: anywhere;
}

@media (hover: none) and (pointer: coarse) {
  .roller__die,
  .roller__expr,
  .roller__row .btn {
    min-height: 44px;
  }
}
</style>
