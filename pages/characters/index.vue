<script setup lang="ts">
// Your heroes (design/screens/redesign ShellPhone): a card per hero with its system and where
// it sits, then the tables where a hero of yours is seated. New hero goes to a builder; the
// PF2e and 5e builders' "start a blank sheet" links land here with `?blank=<system>`.
import { MAX_CHARACTERS } from '~/stores/character'
import type { GameSystem } from '~/types'
import { heroStatus } from '~/utils/dashboard'
import { systemLabel } from '~/utils/systems'

definePageMeta({ middleware: 'auth' })
useHead({ title: 'Characters · Lantern' })

const route = useRoute()
const store = useCharacterStore()
const snackbar = useSnackbarStore()
const { layout } = useBoardLayout()
const { tables, load, boardLink } = useTables()

const seated = computed(() => tables.value.filter((t) => t.heroId))

// --- Blank sheet ----------------------------------------------------------------------------
const blankOpen = ref(false)
const blankSystem = ref<GameSystem>('pf2e')
const blankName = ref('')
const creating = ref(false)

function openBlank(system: GameSystem) {
  blankSystem.value = system
  blankName.value = ''
  blankOpen.value = true
}

async function createBlank() {
  const name = blankName.value.trim()
  if (!name) return
  creating.value = true
  try {
    const created = await store.create(blankSystem.value, name)
    blankOpen.value = false
    await navigateTo(`/character/${created.id}`)
  } catch (err) {
    snackbar.error(err, 'Could not create the character')
  } finally {
    creating.value = false
  }
}

onMounted(async () => {
  const blank = route.query.blank
  if (blank === 'pf2e' || blank === 'dnd5e') {
    openBlank(blank)
    void navigateTo({ query: {} }, { replace: true })
  }
  try {
    await load()
  } catch (err) {
    snackbar.error(err, 'Could not load your characters')
  }
})
</script>

<template>
  <div class="chars" :class="`chars--${layout}`">
    <AppBarSection v-if="layout !== 'desktop'">
      <CharacterNewHero variant="primary" :label="layout === 'phone' ? 'New' : 'New hero'" />
    </AppBarSection>

    <header class="chars__head">
      <h1>Characters</h1>
      <span class="chars__meta">{{ store.characters.length }} of {{ MAX_CHARACTERS }} slots</span>
      <div v-if="layout === 'desktop'" class="chars__new">
        <CharacterNewHero variant="primary" />
      </div>
    </header>

    <div
      v-if="store.loading && !store.loaded"
      class="spinner"
      role="status"
      aria-label="Loading characters"
    />
    <div v-else-if="!store.characters.length" class="panel chars__empty">
      <h2>No heroes yet</h2>
      <p>Build one from class data in Nimble, Pathfinder 2e or D&amp;D 5e.</p>
      <CharacterNewHero variant="primary" label="Make your first hero" />
    </div>
    <section v-else aria-label="Your heroes" class="chars__grid">
      <CharacterCard
        v-for="c in store.characters"
        :key="c.id"
        :character="c"
        :status="heroStatus(c.id, tables)"
        system
      />
    </section>

    <section v-if="seated.length" class="chars__tables" aria-labelledby="seated-h">
      <h2 id="seated-h" class="cap">At the table</h2>
      <NuxtLink v-for="t in seated" :key="t.id" :to="boardLink(t.id)" class="seat">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3 5 6v5c0 4.4 3 8.2 7 10 4-1.8 7-5.6 7-10V6l-7-3Z" />
        </svg>
        <span class="seat__text">
          <b>{{ t.name }}</b>
          <span v-if="t.fighting"
            >Round {{ t.round
            }}<template v-if="t.acting">
              · {{ t.myTurn ? 'Your turn' : `${t.acting} is acting` }}</template
            ></span
          >
          <span v-else>{{ t.heroName ?? 'Your hero' }} · no encounter running</span>
        </span>
        <span class="seat__cta">Open board ›</span>
      </NuxtLink>
    </section>

    <UiDialog v-model="blankOpen" title="Blank sheet" width="460px">
      <template #eyebrow>
        <span class="badge" :class="`badge--${blankSystem}`" style="margin-bottom: 8px">
          {{ systemLabel(blankSystem) }}
        </span>
      </template>
      <form class="stack" @submit.prevent="createBlank">
        <div class="field">
          <label for="new-char-name">Character name</label>
          <input
            id="new-char-name"
            v-model="blankName"
            class="input"
            maxlength="80"
            required
            autofocus
          />
          <span class="hint">You fill in the rest of the sheet yourself.</span>
        </div>
        <div class="row" style="justify-content: flex-end">
          <button type="button" class="btn btn--ghost" @click="blankOpen = false">Cancel</button>
          <button type="submit" class="btn" :disabled="creating || !blankName.trim()">
            {{ creating ? 'Creating…' : 'Create blank sheet' }}
          </button>
        </div>
      </form>
    </UiDialog>
  </div>
</template>

<style scoped lang="scss">
.chars {
  box-sizing: border-box;
  width: 100%;
  max-width: 1400px;
  margin: 0 auto;
  padding: 20px 20px 32px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.chars__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;

  h1 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 24px;
    letter-spacing: var(--display-spacing, 0.06em);
  }
}

.chars__meta {
  font-size: 13px;
  color: var(--page-muted);
}

.chars__new {
  margin-left: auto;
  align-self: center;
}

.chars__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 12px;
}

.chars__empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding: 20px;

  h2 {
    margin: 0;
    font-size: 18px;
  }

  p {
    margin: 0;
    color: var(--panel-soft);
  }
}

.chars__tables {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 720px;
}

.cap {
  margin: 0;
  font-family: var(--font-body);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--page-muted);
}

.seat {
  --accent-text: var(--accent-ink);

  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 11px 12px;
  border-radius: min(var(--radius-panel), 12px);
  border: 1px solid var(--panel-line-strong, var(--panel-line));
  background: var(--panel-bg);
  color: var(--panel-text);
  text-decoration: none;

  svg {
    flex: none;
    width: 22px;
    height: 22px;
    fill: none;
    stroke: var(--accent-text);
    stroke-width: 1.8;
    stroke-linejoin: round;
  }

  &:hover,
  &:focus-visible {
    border-color: var(--accent);
  }
}

.seat__text {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;

  b,
  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  b {
    font-family: var(--font-heading);
    font-weight: 600;
  }

  span {
    font-size: 11px;
    color: var(--panel-muted);
  }
}

.seat__cta {
  flex: none;
  font-size: 12px;
  color: var(--accent-text);
}

.chars--phone {
  padding: 12px 12px 24px;
  gap: 14px;

  .chars__head h1 {
    font-size: 20px;
  }

  .chars__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
}
</style>
