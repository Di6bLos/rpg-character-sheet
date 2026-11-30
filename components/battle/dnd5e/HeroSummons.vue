<script setup lang="ts">
// A 5e hero's companions and summons in the battle board's hero column (Nimble's HeroSummons'
// twin, useDnd5eSummons): one row each with its HP (− / +), AC, its first attack as a Command
// (or attack) button, its first Multiattack routine, and one of your attacks when it can take one, Revive for a downed
// companion, and Slain / Dismiss. The full stat card is the sheet's Companions panel. Results
// also go to party chat. On touch the buttons are 44px targets.
import type { Dnd5eSheet } from '~/types/sheets'
import type { Dnd5eSummonView } from '~/utils/dnd5eSummons'

const { draft } = useSheet<Dnd5eSheet>()
const chat = useBoardChat()
const { canEdit, views, why, attack, multiattack, hp, slay, dismiss, revive, resultFor } =
  useDnd5eSummons({
    onResult: (line) => void chat.send(`${draft.value.name} · ${line}`, 'party', 'action'),
  })
const { touch } = useBoardLayout()

const first = (v: Dnd5eSummonView) => v.attacks[0]
const COMMAND_COST: Record<Dnd5eSummonView['command'], string> = {
  bonus: ' · Bonus Action',
  action: ' · Magic action',
  free: '',
  none: '',
}
</script>

<template>
  <div v-if="views.length" class="sum" :class="{ 'sum--touch': touch }">
    <span class="sect">Companions &amp; summons</span>
    <ul class="sum__list">
      <li v-for="v in views" :key="v.summon.id" class="sum__row">
        <div class="sum__top">
          <span class="sum__name">{{ v.summon.name }}</span>
          <span class="sum__meta">
            <template v-if="v.summon.ac">AC {{ v.summon.ac }} · </template>
            <template v-if="v.summon.hpMax"
              >{{ v.down ? 'Down' : `${v.summon.hp}/${v.summon.hpMax} HP`
              }}<template v-if="v.summon.tempHp"> +{{ v.summon.tempHp }}</template></template
            >
          </span>
          <template v-if="v.summon.hpMax && !v.down">
            <button
              type="button"
              class="step step--xs"
              :aria-label="`${v.summon.name} takes 1 damage`"
              :disabled="!canEdit"
              @click="hp(v, -1)"
            >
              −
            </button>
            <button
              type="button"
              class="step step--xs"
              :aria-label="`${v.summon.name} heals 1`"
              :disabled="!canEdit || v.summon.hp >= v.summon.hpMax"
              @click="hp(v, 1)"
            >
              +
            </button>
          </template>
        </div>
        <div class="sum__btns">
          <button
            v-if="first(v) && v.command !== 'none' && !v.down"
            type="button"
            class="btn btn--sm btn--wrap"
            :disabled="!canEdit || !!why(v)"
            :title="why(v) || `${first(v)!.name}: ${first(v)!.damage}`"
            @click="attack(v, first(v)!.key)"
          >
            {{ why(v) || `${first(v)!.name}${COMMAND_COST[v.command]}` }}
          </button>
          <button
            v-if="v.multiattacks[0] && v.command !== 'none' && !v.down"
            type="button"
            class="btn btn--sm btn--wrap"
            :disabled="!canEdit || !!why(v)"
            :title="why(v) || `Multiattack: ${v.multiattacks[0].label}`"
            @click="multiattack(v, v.multiattacks[0].keys)"
          >
            {{ why(v) || `Multiattack${COMMAND_COST[v.command]}` }}
          </button>
          <button
            v-if="first(v) && !v.down && v.attackSwap && first(v)!.bonus !== null"
            type="button"
            class="btn btn--ghost btn--sm btn--wrap"
            :disabled="!canEdit || !!why(v, true)"
            :title="why(v, true) || 'In place of one attack of your Attack action'"
            @click="attack(v, first(v)!.key, true)"
          >
            {{ why(v, true) || 'Your attack' }}
          </button>
          <button
            v-if="v.down && v.revive"
            type="button"
            class="btn btn--quiet btn--sm"
            :disabled="!canEdit"
            @click="revive(v)"
          >
            Revive
          </button>
          <button
            v-else-if="v.summon.hpMax"
            type="button"
            class="btn btn--quiet btn--sm"
            :aria-label="`Mark ${v.summon.name} slain`"
            :disabled="!canEdit"
            @click="slay(v)"
          >
            Slain
          </button>
          <button
            type="button"
            class="btn btn--quiet btn--sm"
            :aria-label="`Dismiss ${v.summon.name}`"
            :disabled="!canEdit"
            @click="dismiss(v)"
          >
            Dismiss
          </button>
        </div>
        <p v-if="resultFor(`summon:${v.summon.id}`)" class="sum__result" role="status">
          {{ resultFor(`summon:${v.summon.id}`) }}
        </p>
      </li>
    </ul>
  </div>
</template>

<style scoped lang="scss">
.sum {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sum__list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.sum__row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px 0;
  border-bottom: 1px solid var(--track);
  font-size: 13px;
}

.sum__top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.sum__name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}

.sum__meta {
  font-size: 12px;
  color: var(--page-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.sum__btns {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;

  .btn {
    min-height: 28px;
    font-size: 12px;
  }
}

.sum__result {
  margin: 0;
  font-size: 12px;
  color: var(--page-soft);
}

.sum--touch {
  .sum__row {
    gap: 8px;
    padding: 8px 0;
    font-size: 14px;
  }

  .sum__btns .btn,
  .step {
    min-height: 44px;
    min-width: 44px;
    padding: 0 14px;
    font-size: 13px;
  }
}
</style>
