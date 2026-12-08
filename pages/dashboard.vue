<script setup lang="ts">
// The hub (design/screens/redesign Dash, DashTablet, DashPhone): the tables you sit at with
// what's happening there, your heroes and where each sits, and a rail with what needs you and
// the latest chat at your tables. Desktop: main column + 360px rail. Tablet: tables across
// the top, heroes beside a 300px rail. Phone: the first table, heroes as rows, Needs you.
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '~/lib/supabase'
import type { InitiativeRow, Message, RosterEntry } from '~/types'
import { chatReadAt } from '~/composables/useCampaignChat'
import { threadsOf } from '~/utils/chat'
import { heroStatus, needsYou, sortTables, tableCard, type TableEncounter } from '~/utils/dashboard'
import { plural, timeAgo } from '~/utils/format'
import { authorLabel } from '~/utils/roster'
import { lineageLine } from '~/utils/sheetDefaults'
import { systemLabel } from '~/utils/systems'
import { MAX_CHARACTERS } from '~/stores/character'

definePageMeta({ middleware: 'auth' })
useHead({ title: 'Dashboard · Lantern' })

const auth = useAuthStore()
const campaigns = useCampaignStore()
const characters = useCharacterStore()
const snackbar = useSnackbarStore()
const { layout } = useBoardLayout()
const phone = computed(() => layout.value === 'phone')

type DashMessage = Message & { sender: { display_name: string } | null }

/** Recent messages per campaign; enough to count what's unread since the last visit to the chat. */
const PER_CAMPAIGN = 50
/** Feed lines shown in "Latest at your tables". */
const FEED_SIZE = 4

const messages = ref<Record<string, DashMessage[]>>({})
const rosters = ref<Record<string, RosterEntry[]>>({})
const encounters = ref<Record<string, TableEncounter | null>>({})
const loading = ref(true)
let channel: RealtimeChannel | null = null

const campaignIds = computed(() => campaigns.campaigns.map((c) => c.id))

function boardLink(campaignId: string) {
  const c = campaigns.byId(campaignId)
  return `/campaigns/${campaignId}/${c?.myRole === 'gm' ? 'gm' : 'board'}/battle`
}
function journalLink(campaignId: string) {
  const c = campaigns.byId(campaignId)
  return `/campaigns/${campaignId}/${c?.myRole === 'gm' ? 'gm' : 'board'}/journal`
}

// --- Tables ---------------------------------------------------------------------------------
const heroNames = computed(() =>
  Object.fromEntries(characters.characters.map((c) => [c.id, c.name])),
)
const tables = computed(() =>
  sortTables(
    campaigns.campaigns.map((c) =>
      tableCard(
        {
          id: c.id,
          name: c.name,
          system: c.system,
          myRole: c.myRole,
          myCharacterId: c.myCharacterId,
          gmName: c.gmName,
          playerCount: c.playerCount,
          encounter: encounters.value[c.id] ?? null,
        },
        heroNames.value,
      ),
    ),
  ),
)
/** The phone shows one table: the most pressing. */
const shownTables = computed(() => (phone.value ? tables.value.slice(0, 1) : tables.value))

function party(campaignId: string) {
  return (rosters.value[campaignId] ?? []).filter((r) => r.role === 'player')
}

async function loadEncounter(campaignId: string) {
  const [rows, enc] = await Promise.all([
    supabase.rpc('campaign_initiative', { p_campaign: campaignId }),
    supabase
      .from('encounters')
      .select('round, active_combatant')
      .eq('campaign_id', campaignId)
      .maybeSingle(),
  ])
  if (rows.error) throw rows.error
  const list = (rows.data ?? []) as InitiativeRow[]
  const e = enc.data as { round: number; active_combatant: string | null } | null
  encounters.value = {
    ...encounters.value,
    [campaignId]: {
      combatants: list.map((r) => ({ id: r.id, name: r.name, character_id: r.character_id })),
      round: e?.round ?? 1,
      activeId: e?.active_combatant ?? null,
    },
  }
}

async function loadRosters() {
  const ids = campaignIds.value
  const res = await Promise.allSettled(ids.map((id) => campaigns.roster(id)))
  ids.forEach((id, i) => {
    const row = res[i]
    if (row?.status === 'fulfilled') rosters.value[id] = row.value
  })
}

// --- Heroes ---------------------------------------------------------------------------------
const heroes = computed(() =>
  characters.characters.map((c) => ({
    character: c,
    classLine: lineageLine(c.sheet),
    status: heroStatus(c.id, tables.value),
  })),
)

// --- Messages: unread counts and the feed ----------------------------------------------------
/** Counts messages from others newer than the board chat's read marker for their thread. */
function unreadIn(campaignId: string, list: DashMessage[]): number {
  const me = auth.userId ?? ''
  return list.filter(
    (m) =>
      m.sender_id !== me &&
      threadsOf(m, me).some((t) => m.created_at > chatReadAt(me, campaignId, t)),
  ).length
}

async function loadMessages(campaignId: string) {
  const { data, error } = await supabase
    .from('messages')
    .select('*, sender:profiles!messages_sender_id_fkey(display_name)')
    .eq('campaign_id', campaignId)
    // Game lines (battle board rolls) aren't news; the board chat can show them.
    .neq('kind', 'action')
    .order('created_at', { ascending: false })
    .limit(PER_CAMPAIGN)
  if (error) throw error
  messages.value = { ...messages.value, [campaignId]: (data ?? []) as unknown as DashMessage[] }
}

function fromLabel(m: DashMessage) {
  const c = campaigns.byId(m.campaign_id)
  const gm = c && m.sender_id === c.created_by ? ' (GM)' : ''
  if (m.sender_id === auth.userId) return 'You' + gm
  const label = authorLabel(rosters.value[m.campaign_id] ?? [], m.sender_id, m.sender?.display_name)
  return label.primary + gm
}

const feed = computed(() =>
  Object.values(messages.value)
    .flatMap((list) => list.slice(0, FEED_SIZE))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, FEED_SIZE),
)

// --- Needs you ------------------------------------------------------------------------------
const needs = computed(() =>
  needsYou({
    tables: tables.value,
    invites: campaigns.invites.map((i) => ({
      id: i.id,
      inviterName: i.inviterName,
      campaignName: i.campaign.name,
      system: systemLabel(i.campaign.system),
    })),
    unread: campaigns.campaigns.map((c) => ({
      campaignId: c.id,
      campaignName: c.name,
      count: unreadIn(c.id, messages.value[c.id] ?? []),
      to: boardLink(c.id),
    })),
    heroes: heroes.value.map((h) => ({
      id: h.character.id,
      name: h.character.name,
      classLine: h.classLine,
      backstory: (h.character.sheet as { backstory?: string }).backstory ?? '',
    })),
    boardLink,
  }),
)
const NEED_TONE: Record<string, string> = {
  turn: 'accent',
  invite: 'teal',
  unread: 'teal',
  backstory: 'muted',
}

// --- Header ---------------------------------------------------------------------------------
const today = new Date().toLocaleDateString(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})
const summary = computed(() =>
  [
    today,
    `${characters.characters.length} ${characters.characters.length === 1 ? 'hero' : 'heroes'}`,
    plural(campaigns.campaigns.length, 'table'),
  ].join(' · '),
)

// --- Loading and live updates ---------------------------------------------------------------
function subscribe() {
  if (channel) void supabase.removeChannel(channel)
  if (!campaignIds.value.length) return
  channel = supabase
    .channel('dashboard-live')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
      const row = payload.new as Message
      if (!campaignIds.value.includes(row.campaign_id)) return
      // The global notifications store announces it; here that campaign's lines refresh.
      loadMessages(row.campaign_id).catch(() => undefined)
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'encounters' }, (payload) => {
      const id = ((payload.new ?? payload.old) as { campaign_id?: string }).campaign_id
      if (id && campaignIds.value.includes(id)) loadEncounter(id).catch(() => undefined)
    })
    .subscribe()
}

onMounted(async () => {
  try {
    await Promise.all([campaigns.fetchMine(true), characters.fetchMine()])
    await Promise.allSettled([
      ...campaignIds.value.map(loadMessages),
      ...campaignIds.value.map(loadEncounter),
      loadRosters(),
    ])
    subscribe()
  } catch (err) {
    snackbar.error(err, 'Could not load your dashboard')
  } finally {
    loading.value = false
  }
})

onBeforeUnmount(() => {
  if (channel) void supabase.removeChannel(channel)
})
</script>

<template>
  <div class="dash" :class="`dash--${layout}`">
    <AppBarSection v-if="layout !== 'desktop'">
      <CharacterNewHero variant="primary" :label="phone ? 'New' : 'New hero'" />
    </AppBarSection>

    <header class="dash__head">
      <h1>Welcome back, {{ auth.profile?.display_name ?? 'adventurer' }}</h1>
      <span class="dash__meta">{{ summary }}</span>
    </header>

    <div class="dash__grid">
      <!-- At the table -->
      <section class="dash__tables" aria-labelledby="tables-h">
        <h2 id="tables-h" class="cap">At the table</h2>
        <div v-if="loading && !tables.length" class="spinner" role="status" aria-label="Loading" />
        <article v-else-if="!tables.length" class="panel table table--empty">
          <div class="table__body">
            <h3>No table yet</h3>
            <p class="table__line">
              Run your own campaign, or join a friend’s with their invite link.
            </p>
          </div>
          <NuxtLink to="/campaigns" class="btn btn--sm">Go to campaigns</NuxtLink>
        </article>
        <article
          v-for="t in shownTables"
          :key="t.id"
          class="panel table"
          :class="{ 'table--hot': t.myTurn }"
        >
          <span class="table__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M12 3 5 6v5c0 4.4 3 8.2 7 10 4-1.8 7-5.6 7-10V6l-7-3Z" />
            </svg>
          </span>
          <div class="table__body">
            <div class="table__title">
              <h3>{{ t.name }}</h3>
              <span class="badge" :class="`badge--${t.system}`">{{ systemLabel(t.system) }}</span>
              <span v-if="t.fighting" class="chip-live"><i />In an encounter</span>
              <span v-else-if="t.gm" class="chip-quiet">You run it</span>
            </div>
            <p class="table__line">
              <template v-if="t.fighting">
                Round <b>{{ t.round }}</b>
                <template v-if="t.acting">
                  · <b class="table__acting">{{ t.myTurn ? 'You' : t.acting }}</b>
                  {{ t.myTurn ? 'are' : 'is' }} acting</template
                >
              </template>
              <template v-else>No encounter running</template>
              <template v-if="t.heroName"> · you play {{ t.heroName }}</template>
              <template v-else-if="!t.gm"> · no hero seated yet</template>
            </p>
            <div class="table__people">
              <UiAvatar
                v-for="p in party(t.id).slice(0, 6)"
                :key="p.user_id"
                :name="p.character_name ?? p.display_name"
                :portrait-path="p.portrait_path"
                :size="28"
              />
              <span>{{ t.people }}</span>
            </div>
          </div>
          <div class="table__actions">
            <NuxtLink
              :to="boardLink(t.id)"
              class="btn btn--sm"
              :class="{ 'btn--ghost': !(t.fighting || t.myTurn) }"
              >{{ t.gm ? 'GM console' : 'Open board' }}</NuxtLink
            >
            <NuxtLink v-if="t.heroId" :to="`/character/${t.heroId}`" class="btn btn--ghost btn--sm"
              >Open {{ t.heroName ?? 'hero' }}</NuxtLink
            >
            <NuxtLink v-else :to="journalLink(t.id)" class="btn btn--ghost btn--sm"
              >Journal</NuxtLink
            >
          </div>
        </article>
        <NuxtLink v-if="phone && tables.length > 1" to="/campaigns" class="dash__more"
          >All {{ tables.length }} tables ›</NuxtLink
        >
      </section>

      <!-- Your heroes -->
      <section class="dash__heroes" aria-labelledby="heroes-h">
        <div class="dash__sechead">
          <h2 id="heroes-h" class="cap">Your heroes</h2>
          <span class="dash__count"
            >{{ characters.characters.length }} of {{ MAX_CHARACTERS }} slots</span
          >
          <NuxtLink to="/characters" class="dash__all">All characters ›</NuxtLink>
        </div>
        <p v-if="characters.loaded && !heroes.length" class="panel dash__empty">
          No heroes yet. <CharacterNewHero variant="primary" label="Make your first hero" />
        </p>
        <ul v-else-if="phone" class="hero-rows panel">
          <li v-for="h in heroes" :key="h.character.id">
            <NuxtLink :to="`/character/${h.character.id}`" class="hero-row">
              <span class="hero-row__art"
                ><CharacterArt :character="h.character" :sigil="34"
              /></span>
              <span class="hero-row__text">
                <b>{{ h.character.name }}</b>
                <span>Level {{ h.character.level }} · {{ h.classLine }}</span>
              </span>
              <span class="hero-row__status" :class="`tone--${h.status.tone}`">{{
                h.status.tone === 'acting' ? 'Acting now' : h.status.text
              }}</span>
            </NuxtLink>
          </li>
        </ul>
        <div v-else class="hero-grid">
          <NuxtLink
            v-for="h in heroes"
            :key="h.character.id"
            :to="`/character/${h.character.id}`"
            class="hero-card"
          >
            <span class="hero-card__art"
              ><CharacterArt :character="h.character" :sigil="64"
            /></span>
            <span class="hero-card__body">
              <b>{{ h.character.name }}</b>
              <span>Level {{ h.character.level }} · {{ h.classLine }}</span>
              <span :class="`tone--${h.status.tone}`">{{ h.status.text }}</span>
            </span>
          </NuxtLink>
        </div>
      </section>

      <!-- Rail -->
      <aside class="dash__rail" aria-label="For you">
        <section class="panel rail-card" aria-labelledby="needs-h">
          <div class="rail-card__head">
            <h2 id="needs-h">Needs you</h2>
            <span v-if="needs.length" class="rail-card__count">{{ needs.length }}</span>
          </div>
          <ul v-if="needs.length" class="needs">
            <li v-for="n in needs" :key="n.key">
              <i :class="`dot dot--${NEED_TONE[n.kind]}`" aria-hidden="true" />
              <span class="needs__text">
                <b>{{ n.title }}</b>
                <span>{{ n.note }}</span>
              </span>
              <NuxtLink :to="n.to" class="needs__cta"
                >{{ n.cta }}<span class="sr-only">: {{ n.title }}</span></NuxtLink
              >
            </li>
          </ul>
          <p v-else class="rail-card__empty">Nothing waiting on you.</p>
        </section>

        <section v-if="!phone" class="panel rail-card" aria-labelledby="feed-h">
          <h2 id="feed-h" class="rail-card__title">Latest at your tables</h2>
          <ul v-if="feed.length" class="feed">
            <li v-for="m in feed" :key="m.id">
              <NuxtLink :to="boardLink(m.campaign_id)" class="feed__row">
                <span class="feed__top">
                  <b>{{ fromLabel(m) }}</b>
                  <span
                    >{{ campaigns.byId(m.campaign_id)?.name }} · {{ timeAgo(m.created_at) }}</span
                  >
                </span>
                <span class="feed__text">
                  <span v-if="m.recipient_ids" class="feed__private">Private · </span>{{ m.body }}
                </span>
              </NuxtLink>
            </li>
          </ul>
          <p v-else class="rail-card__empty">Chat from your campaigns shows up here.</p>
        </section>

        <CharacterNewHero v-if="layout === 'desktop'" class="rail-new" />
      </aside>
    </div>
  </div>
</template>

<style scoped lang="scss">
.dash {
  box-sizing: border-box;
  width: 100%;
  max-width: 1400px;
  margin: 0 auto;
  padding: 20px 20px 32px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.dash__head {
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

.dash__meta {
  font-size: 13px;
  color: var(--page-muted);
}

// Accent as text on the panel surface (readable on Cursed parchment).
.panel,
.hero-card {
  --accent-text: var(--accent-ink);
}

// Desktop: tables and heroes in the main column, the rail on the right.
.dash__grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  grid-template-areas:
    'tables rail'
    'heroes rail';
  grid-template-rows: auto 1fr;
  gap: 18px 20px;
  align-items: start;
}

.dash__tables {
  grid-area: tables;
}
.dash__heroes {
  grid-area: heroes;
}
.dash__rail {
  grid-area: rail;
}

.dash__tables,
.dash__heroes,
.dash__rail {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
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

// --- At the table ---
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

  .btn {
    justify-content: center;
  }
}

.dash__more {
  font-size: 13px;
  text-decoration: none;
}

// --- Heroes ---
.dash__sechead {
  display: flex;
  align-items: baseline;
  gap: 12px;
}

.dash__count {
  font-size: 11px;
  color: var(--page-muted);
}

.dash__all {
  margin-left: auto;
  font-size: 12px;
  text-decoration: none;
}

.dash__empty {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin: 0;
  padding: 16px;
}

.hero-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: 12px;
}

.hero-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: min(var(--radius-panel), 12px);
  border: 1px solid var(--panel-line);
  background: var(--panel-bg);
  color: var(--panel-text);
  text-decoration: none;

  &:hover,
  &:focus-visible {
    border-color: var(--accent);
  }
}

.hero-card__art {
  height: 120px;
  border-bottom: 1px solid var(--panel-line);
  background: var(--panel-field);
}

.hero-card__body {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 9px 11px 11px;

  > * {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  b {
    font-family: var(--font-heading);
    font-size: 16px;
  }

  span {
    font-size: 11px;
    color: var(--panel-muted);
  }
}

.tone--acting {
  color: var(--secondary, var(--accent-text)) !important;
  font-weight: 600;
}

.tone--table {
  color: var(--panel-soft) !important;
}

.hero-rows {
  list-style: none;
  margin: 0;
  padding: 4px 12px;

  li + li {
    border-top: 1px solid var(--panel-line);
  }
}

.hero-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 56px;
  color: var(--panel-text);
  text-decoration: none;
}

.hero-row__art {
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  overflow: hidden;
  border: 1px solid var(--panel-line);
  background: var(--panel-field);
  font-size: 12px;
}

.hero-row__text {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;

  b,
  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  span {
    font-size: 12px;
    color: var(--panel-muted);
  }
}

.hero-row__status {
  flex: none;
  max-width: 40%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--panel-muted);
}

// --- Rail ---
.rail-card {
  padding: 14px 16px;
}

.rail-card__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 10px;
}

.rail-card__head h2,
.rail-card__title {
  margin: 0;
  font-family: var(--font-heading);
  font-size: 15px;
  font-weight: 600;
}

.rail-card__title {
  margin-bottom: 10px;
}

.rail-card__count {
  font-size: 11px;
  font-weight: 700;
  color: var(--on-accent);
  background: var(--accent);
  border-radius: 999px;
  padding: 2px 8px;
}

.rail-card__empty {
  margin: 0;
  font-size: 13px;
  color: var(--panel-muted);
}

.needs,
.feed {
  list-style: none;
  margin: 0;
  padding: 0;
}

.needs li {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 6px 0;
  border-top: 1px solid var(--panel-line);
}

.dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.dot--accent {
  background: var(--accent);
}
.dot--teal {
  background: var(--secondary, var(--accent));
}
.dot--muted {
  background: var(--panel-muted);
}

.needs__text {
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
    font-size: 13px;
    white-space: normal;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  span {
    font-size: 11px;
    color: var(--panel-muted);
  }
}

.needs__cta {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 44px;
  min-height: 44px;
  padding: 0 4px;
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
  color: var(--accent-text);
}

.feed li {
  border-top: 1px solid var(--panel-line);
}

.feed__row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 0;
  color: inherit;
  text-decoration: none;

  &:hover .feed__text,
  &:focus-visible .feed__text {
    color: var(--panel-text);
  }
}

.feed__top {
  display: flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;

  b {
    flex: none;
    font-size: 12px;
    color: var(--accent-text);
  }

  span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 10px;
    color: var(--panel-muted);
  }
}

.feed__text {
  font-size: 12px;
  line-height: 1.45;
  color: var(--panel-soft);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.feed__private {
  font-style: italic;
}

.rail-new {
  justify-content: center;
}

// --- Tablet: tables across the top; heroes beside a 300px rail ---
// Touch sizes on tablet and phone: 44px buttons and text links.
.dash--tablet,
.dash--phone {
  .table__actions .btn {
    min-height: 44px;
  }

  .dash__all,
  .dash__more {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin-block: -12px;
  }
}

// Classes from useBoardLayout, so a phone turned sideways gets the phone layout too.
.dash--tablet {
  .dash__grid {
    grid-template-columns: minmax(0, 1fr) 300px;
    grid-template-areas:
      'tables tables'
      'heroes rail';
    grid-template-rows: auto auto;
  }

  .hero-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

// --- Phone: one column; tables, heroes, then Needs you ---

.dash--phone {
  padding: 14px 14px 24px;
  gap: 14px;

  .dash__head h1 {
    font-size: 20px;
  }

  .dash__grid {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      'tables'
      'heroes'
      'rail';
  }

  .table {
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
  }

  .table__icon {
    display: none;
  }

  .table__actions {
    flex-direction: row;

    .btn {
      flex: 1 1 0;
      min-height: 44px;
    }
  }
}
</style>
