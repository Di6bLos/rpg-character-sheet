<script setup lang="ts">
// One campaign as a card (design/screens/redesign Dash, Camps): system, "In an encounter" or
// "You run it", the round and who is acting, the party, and the caller's actions in the slot.
// `compact` stacks it for phones (actions in a row below); `touch` makes the buttons 44px.
import type { RosterEntry } from '~/types'
import type { TableCard } from '~/utils/dashboard'
import { systemLabel } from '~/utils/systems'

defineProps<{
  table: TableCard
  party: RosterEntry[]
  compact?: boolean
  touch?: boolean
  /** Shown after the people line ("next session Fri 7pm"). */
  extra?: string
}>()
</script>

<template>
  <article
    class="panel table"
    :class="{ 'table--hot': table.myTurn, 'table--compact': compact, 'table--touch': touch }"
  >
    <span class="table__icon" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d="M12 3 5 6v5c0 4.4 3 8.2 7 10 4-1.8 7-5.6 7-10V6l-7-3Z" />
      </svg>
    </span>
    <div class="table__body">
      <div class="table__title">
        <h3>{{ table.name }}</h3>
        <span class="badge" :class="`badge--${table.system}`">{{ systemLabel(table.system) }}</span>
        <span v-if="table.fighting" class="chip-live"><i />In an encounter</span>
        <span v-else-if="table.gm" class="chip-quiet">You run it</span>
      </div>
      <p class="table__line">
        <template v-if="table.fighting">
          Round <b>{{ table.round }}</b>
          <template v-if="table.acting">
            · <b class="table__acting">{{ table.myTurn ? 'You' : table.acting }}</b>
            {{ table.myTurn ? 'are' : 'is' }} acting</template
          >
        </template>
        <template v-else>No encounter running</template>
        <template v-if="table.heroName"> · you play {{ table.heroName }}</template>
        <template v-else-if="!table.gm"> · no hero seated yet</template>
      </p>
      <div class="table__people">
        <UiAvatar
          v-for="p in party.slice(0, 6)"
          :key="p.user_id"
          :name="p.character_name ?? p.display_name"
          :portrait-path="p.portrait_path"
          :size="28"
        />
        <span
          >{{ table.people }}<template v-if="extra"> · {{ extra }}</template></span
        >
      </div>
    </div>
    <div class="table__actions">
      <slot />
    </div>
  </article>
</template>

<style scoped lang="scss">
.table {
  --accent-text: var(--accent-ink);
}

.table {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 14px 16px;
}

.table--hot {
  border-color: var(--accent);
}

.table__icon {
  flex: none;
  width: 52px;
  height: 52px;
  border-radius: 12px;
  border: 1px solid var(--panel-line);
  background: var(--panel-inset);
  display: grid;
  place-items: center;

  svg {
    width: 26px;
    height: 26px;
    fill: none;
    stroke: var(--panel-muted);
    stroke-width: 1.8;
    stroke-linejoin: round;
  }

  .table--hot & svg {
    stroke: var(--accent-text);
  }
}

.table__body {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.table__title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 9px;

  h3 {
    margin: 0;
    font-family: var(--font-heading);
    font-size: 18px;
    font-weight: 600;
  }
}

.chip-live,
.chip-quiet {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  border-radius: 999px;
  padding: 3px 9px;
}

.chip-live {
  color: var(--ok-text, var(--panel-text));
  background: var(--ok-bg, var(--accent-tint));

  i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--secondary, var(--accent));
  }
}

.chip-quiet {
  color: var(--panel-muted);
  border: 1px solid var(--panel-line);
}

.table__line {
  margin: 0;
  font-size: 13px;
  color: var(--panel-soft);

  b {
    color: var(--panel-text);
  }
}

.table__acting {
  color: var(--accent-text) !important;
}

.table__people {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 2px;

  > span:last-child {
    margin-left: 2px;
    font-size: 11px;
    color: var(--panel-muted);
  }
}

.table__actions {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 8px;

  :slotted(.btn) {
    justify-content: center;
  }
}

.table--touch .table__actions :slotted(.btn) {
  min-height: 44px;
}

.table--compact {
  flex-direction: column;
  align-items: stretch;
  gap: 12px;

  .table__icon {
    display: none;
  }

  .table__actions {
    flex-direction: row;

    :slotted(.btn) {
      flex: 1 1 0;
      min-height: 44px;
    }
  }
}
</style>
