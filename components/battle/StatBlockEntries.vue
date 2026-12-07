<script setup lang="ts">
// The linked stat block's sections (traits, actions, bloodied, last stand…) and GM notes.
// An entry with dice in its text gets a Roll button: the first dice expression rolls
// (thrown in the GM's dice tray) and shows the dice and total in the Encounter panel's result
// banner (`useGmRoll`), as the player's result shows under their actions. Monster rolls stay
// with the GM: each goes to the GM's own battle log as a note only they see, never to the
// party. In a Nimble campaign an attack follows
// the attack rules (`monsterRollKind`): a 1 on the Primary Die misses, its max crits and
// explodes (Core p. 12); minions and flunkies miss on a 1 but never crit (GM's Guide p. 24).
import type { CampaignNpc, StatEntry } from '~/types'
import { findDice, rollDice, rollNimble, showOutcome } from '~/utils/dice'
import { monsterRollKind } from '~/utils/monsterAttack'

const props = defineProps<{ npc: CampaignNpc; name: string }>()

const system = useBattleSystem()
// On touch the Roll buttons are 44px targets, 8px apart.
const { touch } = useBoardLayout()
const gmRoll = useGmRoll()
const auth = useAuthStore()
const chat = useBoardChat()
/** The entry rolled last, marked on its button. */
const last = ref<{ key: string } | null>(null)
watch(
  () => [props.npc.id, props.name],
  () => (last.value = null),
)

/** Shows the roll in the Encounter banner and logs it for the GM alone. */
function report(key: string, text: string) {
  last.value = { key }
  gmRoll.set(text)
  if (auth.userId) void chat.send(text, auth.userId, 'action')
}

const sections = computed(() => (props.npc.stat_block.sections ?? []).filter((s) => s.items.length))

function diceOf(it: StatEntry) {
  return findDice(it.t) ?? findDice(it.n)
}

function roll(it: StatEntry, key: string, section: string) {
  const found = diceOf(it)
  if (!found) return
  const kind =
    system.value === 'nimble' ? monsterRollKind(section, it, props.npc.stat_block) : 'plain'
  if (kind !== 'plain') return rollAttack(it, key, found, kind === 'nocrit')
  const { total, rolls } = rollDice(found.dice)
  const mod = found.dice.mod ? ` ${found.dice.mod > 0 ? '+' : '−'} ${Math.abs(found.dice.mod)}` : ''
  const detail = rolls.length > 1 || mod ? `${rolls.join(' + ')}${mod} = ` : ''
  const text = `${found.text}: ${detail}${total}`
  report(key, `${props.name} · ${it.n || 'Roll'}: ${text}`)
}

/** A Nimble monster attack: Miss on a 1, an exploding crit on the max (unless `noCrit`). */
function rollAttack(
  it: StatEntry,
  key: string,
  found: NonNullable<ReturnType<typeof findDice>>,
  noCrit: boolean,
) {
  const r = rollNimble(found.dice, null, Math.random, 0, { noCrit })
  const label = it.n || 'Attack'
  const result = r.miss ? 'Miss' : r.crit ? `Crit! ${r.total}` : String(r.total)
  const dice = r.dice.join(' + ')
  const mod = found.dice.mod ? ` ${found.dice.mod > 0 ? '+' : '−'} ${Math.abs(found.dice.mod)}` : ''
  const detail = r.miss ? `rolled a 1` : `${dice}${mod}${r.crit ? ' + crit dice' : ''} = ${r.total}`
  report(key, `${props.name} · ${label}: ${found.text}: ${result} (${detail})`)
  showOutcome({
    label,
    total: r.miss ? null : r.total,
    detail: `${props.name} · ${label}: ${result}`,
  })
}
</script>

<template>
  <div class="sbe" :class="{ 'sbe--touch': touch }">
    <section v-for="(sec, si) in sections" :key="`${sec.title}-${si}`" class="sbe__sec">
      <h3 class="sbe__title">{{ sec.title }}</h3>
      <p v-for="(it, i) in sec.items" :key="`${it.n}-${i}`" class="sbe__entry">
        <b v-if="it.n">{{ it.n }}.</b> {{ it.t }}
        <button
          v-if="diceOf(it)"
          type="button"
          class="btn btn--sm sbe__roll"
          :aria-label="`Roll ${it.n || 'it'}: ${diceOf(it)?.text}`"
          :class="{ 'is-last': last?.key === `${si}-${i}` }"
          @click="roll(it, `${si}-${i}`, sec.title)"
        >
          Roll {{ diceOf(it)?.text }}
        </button>
      </p>
    </section>
    <section v-if="npc.gm_notes" class="sbe__sec">
      <h3 class="sbe__title">Notes</h3>
      <p class="sbe__entry sbe__notes">{{ npc.gm_notes }}</p>
    </section>
  </div>
</template>

<style scoped lang="scss">
.sbe {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sbe__sec {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sbe__title {
  margin: 0;
  font-size: 11px !important;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--page-muted);
}

.sbe__entry {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--page-soft);

  b {
    color: var(--page-text);
  }
}

.sbe__roll {
  min-height: 26px;
  margin-left: 4px;
  padding: 0 10px;
  font-size: 12px;
}

.sbe__roll.is-last {
  box-shadow: 0 0 0 2px var(--accent);
}

.sbe__notes {
  white-space: pre-line;
}

// --- Touch -----------------------------------------------------------------------------
.sbe--touch {
  .sbe__sec {
    gap: 8px;
  }

  .sbe__roll {
    min-height: 44px;
    margin: 4px 0 4px 8px;
    padding: 0 14px;
    font-size: 13px;
  }
}
</style>
