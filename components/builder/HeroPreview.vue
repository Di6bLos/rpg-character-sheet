<script setup lang="ts">
// "Your hero" in the builders' preview column (redesign `Build*`): the hero as picked so far,
// their numbers, a note, and what the class gives. Each builder fills it from its own state.
export interface PreviewStat {
  k: string
  v: string
  /** The class's key stat: drawn in the accent. */
  key?: boolean
}
export interface PreviewGrant {
  name: string
  note?: string
}

defineProps<{
  name: string
  /** "Level 1 · Elf Mage" */
  line: string
  stats?: PreviewStat[]
  /** Under the stats ("Stats come at step 3."). */
  note?: string
  givesTitle?: string
  gives?: PreviewGrant[]
  /** "Read the Mage in the Library ›" */
  link?: { to: string; label: string }
}>()
</script>

<template>
  <section class="panel hprev" aria-labelledby="hprev-h">
    <p class="hprev__cap">Your hero</p>
    <div class="hprev__head">
      <div class="hprev__portrait">
        <slot name="portrait"><span class="hprev__blank" aria-hidden="true">?</span></slot>
      </div>
      <div class="hprev__who">
        <h2 id="hprev-h" class="hprev__name" :class="{ 'is-blank': !name }">
          {{ name || 'Unnamed' }}
        </h2>
        <p class="hprev__line">{{ line }}</p>
      </div>
    </div>
    <dl
      v-if="stats?.length"
      class="hprev__stats"
      :style="{ '--n': stats.length === 6 ? 3 : Math.min(stats.length, 4) }"
    >
      <div v-for="s in stats" :key="s.k" class="hprev__stat" :class="{ 'is-key': s.key }">
        <dt>{{ s.k }}</dt>
        <dd>{{ s.v }}</dd>
      </div>
    </dl>
    <p v-if="note" class="hprev__note">{{ note }}</p>
  </section>

  <section v-if="gives?.length" class="panel hprev" aria-labelledby="hprev-g">
    <h2 id="hprev-g" class="hprev__cap">{{ givesTitle ?? 'Gives you' }}</h2>
    <ul class="hprev__gives">
      <li v-for="g in gives" :key="g.name">
        <b>{{ g.name }}</b>
        <span v-if="g.note">{{ g.note }}</span>
      </li>
    </ul>
    <NuxtLink v-if="link" :to="link.to" class="hprev__link">{{ link.label }}</NuxtLink>
  </section>
</template>

<style scoped lang="scss">
.hprev {
  --accent-text: var(--accent-ink);

  padding: 14px 16px;
}

.hprev__cap {
  margin: 0 0 10px;
  font-family: inherit;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--panel-muted);
}

.hprev__head {
  display: flex;
  align-items: stretch;
  gap: 13px;
  margin-bottom: 13px;
}

.hprev__portrait {
  flex: none;
  display: grid;
  place-items: center;
  width: 76px;
  height: 94px;
  border: 1px dashed var(--panel-line);
  border-radius: 11px;
  color: var(--accent-text);
}

.hprev__blank {
  font-family: var(--font-heading);
  font-size: 28px;
  color: var(--panel-muted);
}

.hprev__who {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
}

.hprev__name {
  margin: 0;
  font-size: 20px;
  overflow-wrap: anywhere;

  &.is-blank {
    color: var(--panel-muted);
  }
}

.hprev__line {
  margin: 0;
  font-size: 12px;
  color: var(--panel-soft, var(--panel-text));
}

.hprev__stats {
  display: grid;
  grid-template-columns: repeat(var(--n), minmax(0, 1fr));
  gap: 8px;
  margin: 0;
}

.hprev__stat {
  padding: 6px 4px;
  border: 1px solid var(--panel-line);
  border-radius: 10px;
  text-align: center;

  dt {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.12em;
    color: var(--panel-muted);
  }

  dd {
    margin: 0;
    font-family: var(--font-heading);
    font-size: 20px;
    font-weight: 700;
    line-height: 1.1;
  }

  &.is-key {
    border-color: var(--accent-text);

    dd {
      color: var(--accent-text);
    }
  }
}

.hprev__note {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--panel-muted);
}

.hprev__gives {
  margin: 0 0 10px;
  padding: 0;
  list-style: none;

  li {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 7px 0;
    border-top: 1px solid var(--panel-line);
    font-size: 13px;
  }

  b {
    font-weight: 600;
  }

  span {
    font-size: 12px;
    color: var(--panel-muted);
  }
}

.hprev__link {
  font-size: 13px;
  color: var(--accent-text);
}
</style>
