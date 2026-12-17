<script setup lang="ts">
// Campaigns (design/screens/redesign Camps, CampsTablet, CampsPhone): the tables you sit at,
// each with its board, journal and a ⋯ menu; a rail with Join a table (paste an invite link),
// Invites and, for a GM, Seats to fill. New campaign opens `CampaignCreateDialog`.
import type { PendingInvite } from '~/types'
import { inviteToken, seatsToFill } from '~/utils/campaigns'
import { sessionDate } from '~/utils/format'
import { systemLabel } from '~/utils/systems'

definePageMeta({ middleware: 'auth' })
useHead({ title: 'Campaigns · Lantern' })

const auth = useAuthStore()
const store = useCampaignStore()
const snackbar = useSnackbarStore()
const { layout } = useBoardLayout()
const phone = computed(() => layout.value === 'phone')
const { tables, party, rosters, loading, load, boardLink, journalLink } = useTables()

const createOpen = ref(false)
const responding = ref<string | null>(null)

onMounted(async () => {
  try {
    await load()
  } catch (err) {
    snackbar.error(err, 'Could not load your campaigns')
  }
})

const summary = computed(() => {
  const n = tables.value.length
  const gm = tables.value.filter((t) => t.gm).length
  if (!n) return 'No tables yet'
  return [`${n} active`, gm ? `you run ${gm}` : ''].filter(Boolean).join(' · ')
})

function nextSession(id: string) {
  const c = store.byId(id)
  const at = c?.next_session_at
  return (
    [
      at ? `next session ${sessionDate(at)}` : '',
      c?.recording_notice_at ? 'sessions may be recorded' : '',
    ]
      .filter(Boolean)
      .join(' · ') || undefined
  )
}

// --- Join a table ---------------------------------------------------------------------------
const joinText = ref('')
const joinError = ref('')

function join() {
  const token = inviteToken(joinText.value)
  if (!token) {
    joinError.value = 'That doesn’t look like an invite link. Paste the whole link your GM sent.'
    return
  }
  joinError.value = ''
  void navigateTo(`/join/${token}`)
}

// --- Invites --------------------------------------------------------------------------------
function inviteMeta(invite: PendingInvite) {
  const when = invite.campaign.next_session_at
  return [
    `${invite.inviterName} invited you`,
    systemLabel(invite.campaign.system),
    when ? `starts ${sessionDate(when)}` : '',
    invite.campaign.recording_notice_at ? 'sessions may be recorded' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

async function respond(invite: PendingInvite, accept: boolean) {
  responding.value = invite.id
  try {
    await store.respond(invite.id, accept)
    snackbar.show(accept ? `You joined ${invite.campaign.name}` : 'Invite declined')
    if (accept) await load()
  } catch (err) {
    snackbar.error(err, 'Could not answer the invite')
  } finally {
    responding.value = null
  }
}

// --- Seats to fill (GM) ---------------------------------------------------------------------
const seats = computed(() =>
  seatsToFill(
    store.campaigns
      .filter((c) => c.myRole === 'gm' && rosters.value[c.id])
      .map((c) => ({
        id: c.id,
        name: c.name,
        players: party(c.id).map((p) => ({ seated: !!p.character_id })),
        pendingInvites: c.pendingInvites,
      })),
  ),
)

// --- Leave a table (players) ----------------------------------------------------------------
const leaveTarget = ref<{ id: string; name: string } | null>(null)
const leaving = ref(false)
const leaveOpen = computed({
  get: () => !!leaveTarget.value,
  set: (open: boolean) => {
    if (!open) leaveTarget.value = null
  },
})

function askLeave(id: string, name: string) {
  leaveTarget.value = { id, name }
}

async function confirmLeave() {
  const target = leaveTarget.value
  if (!target) return
  leaving.value = true
  try {
    await store.leave(target.id)
    leaveTarget.value = null
    snackbar.show(`You left ${target.name}`)
  } catch (err) {
    snackbar.error(err, 'Could not leave the campaign')
  } finally {
    leaving.value = false
  }
}

async function copyInvite(campaignId: string) {
  try {
    const link = await store.inviteLink(campaignId)
    try {
      await navigator.clipboard.writeText(link)
      snackbar.show('Invite link copied')
    } catch {
      // Clipboard can be blocked: show the link so it can be copied by hand.
      snackbar.show(link, 'info', 10000)
    }
  } catch (err) {
    snackbar.error(err, 'Could not get the invite link')
  }
}
</script>

<template>
  <div class="camps" :class="`camps--${layout}`">
    <AppBarSection v-if="layout !== 'desktop'">
      <button type="button" class="btn btn--sm camps__barbtn" @click="createOpen = true">
        {{ phone ? 'New' : 'New campaign' }}
      </button>
    </AppBarSection>

    <header class="camps__head">
      <h1>Campaigns</h1>
      <span class="camps__meta">{{ summary }}</span>
      <button
        v-if="layout === 'desktop'"
        type="button"
        class="btn btn--sm camps__new"
        @click="createOpen = true"
      >
        New campaign
      </button>
    </header>

    <div class="camps__grid">
      <section class="camps__list" aria-labelledby="active-h">
        <h2 id="active-h" class="cap">Active</h2>
        <div
          v-if="loading && !tables.length"
          class="spinner"
          role="status"
          aria-label="Loading campaigns"
        />
        <div v-else-if="!tables.length" class="panel camps__empty">
          <h3>No campaigns yet</h3>
          <p>Start one and invite your players, or paste an invite link to join a friend’s.</p>
          <button type="button" class="btn btn--sm" @click="createOpen = true">New campaign</button>
        </div>
        <CampaignTableCard
          v-for="t in tables"
          :key="t.id"
          :table="t"
          :party="party(t.id)"
          :compact="phone"
          :touch="layout !== 'desktop'"
          :extra="nextSession(t.id)"
          class="camps__row"
        >
          <NuxtLink
            :to="boardLink(t.id)"
            class="btn btn--sm"
            :class="{ 'btn--ghost': !(t.fighting || t.myTurn) }"
            >{{ t.gm ? 'GM console' : 'Open board' }}</NuxtLink
          >
          <NuxtLink :to="journalLink(t.id)" class="btn btn--ghost btn--sm">Journal</NuxtLink>
          <UiMenu v-slot="{ close }" :label="`More for ${t.name}`" class="camps__more">
            <button
              v-if="t.gm"
              type="button"
              role="menuitem"
              class="umenu__item"
              @click="(close(), copyInvite(t.id))"
            >
              Copy invite link
            </button>
            <NuxtLink
              v-if="t.heroId"
              :to="`/character/${t.heroId}`"
              role="menuitem"
              class="umenu__item"
              >Open {{ t.heroName ?? 'your hero' }}</NuxtLink
            >
            <button
              v-if="!t.gm"
              type="button"
              role="menuitem"
              class="umenu__item umenu__item--danger"
              @click="(close(), askLeave(t.id, t.name))"
            >
              Leave campaign
            </button>
          </UiMenu>
        </CampaignTableCard>
      </section>

      <aside class="camps__rail" aria-label="Join and invites">
        <section v-if="store.invites.length" class="panel rail-card" aria-labelledby="inv-h">
          <div class="rail-card__head">
            <h2 id="inv-h">Invites</h2>
            <span class="rail-card__count">{{ store.invites.length }}</span>
          </div>
          <div v-for="invite in store.invites" :key="invite.id" class="invite">
            <div class="invite__title">
              <b>{{ invite.campaign.name }}</b>
              <span class="badge" :class="`badge--${invite.campaign.system}`">{{
                systemLabel(invite.campaign.system)
              }}</span>
            </div>
            <p>{{ inviteMeta(invite) }}</p>
            <div class="invite__actions">
              <button
                type="button"
                class="btn btn--sm"
                :disabled="responding === invite.id || auth.isSuspended"
                @click="respond(invite, true)"
              >
                Accept
              </button>
              <button
                type="button"
                class="btn btn--ghost btn--sm"
                :disabled="responding === invite.id"
                @click="respond(invite, false)"
              >
                Decline
              </button>
            </div>
          </div>
        </section>

        <section class="panel rail-card" aria-labelledby="join-h">
          <h2 id="join-h" class="rail-card__title">Join a table</h2>
          <p class="rail-card__note">Paste the invite link your GM sent you.</p>
          <form class="join" @submit.prevent="join">
            <label for="join-link" class="sr-only">Invite link</label>
            <input
              id="join-link"
              v-model="joinText"
              class="input"
              type="text"
              inputmode="url"
              autocapitalize="none"
              autocomplete="off"
              placeholder="https://…/join/…"
              :aria-invalid="!!joinError || undefined"
              :aria-describedby="joinError ? 'join-err' : undefined"
              @input="joinError = ''"
            />
            <p v-if="joinError" id="join-err" class="join__err" role="alert">{{ joinError }}</p>
            <button type="submit" class="btn btn--ghost btn--sm" :disabled="!joinText.trim()">
              Join
            </button>
          </form>
        </section>

        <section v-if="seats.length" class="panel rail-card" aria-labelledby="seats-h">
          <h2 id="seats-h" class="rail-card__title">Seats to fill</h2>
          <div v-for="s in seats" :key="s.id" class="seat">
            <span class="seat__text">
              <b>{{ s.name }}</b>
              <span>{{ s.line }}</span>
            </span>
            <button type="button" class="btn btn--ghost btn--sm" @click="copyInvite(s.id)">
              Copy invite link<span class="sr-only"> for {{ s.name }}</span>
            </button>
          </div>
        </section>
      </aside>
    </div>

    <CampaignCreateDialog v-model="createOpen" @created="load()" />

    <UiDialog
      v-model="leaveOpen"
      :title="`Leave ${leaveTarget?.name ?? 'campaign'}?`"
      alert
      width="460px"
    >
      <p>
        You lose access to its board, journal and messages, and your hero comes off its initiative.
        Your hero stays on your account. The GM can invite you again.
      </p>
      <template #actions>
        <button type="button" class="btn btn--ghost" @click="leaveTarget = null">Stay</button>
        <button type="button" class="btn btn--danger" :disabled="leaving" @click="confirmLeave">
          Leave campaign
        </button>
      </template>
    </UiDialog>
  </div>
</template>

<style scoped lang="scss">
.camps {
  box-sizing: border-box;
  width: 100%;
  max-width: 1400px;
  margin: 0 auto;
  padding: 20px 20px 32px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.camps__head {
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

.camps__meta {
  font-size: 13px;
  color: var(--page-muted);
}

.camps__new {
  margin-left: auto;
  align-self: center;
}

.camps__grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: 18px 20px;
  align-items: start;
}

.camps__list,
.camps__rail {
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

// The row's actions sit in a line on desktop (CTA, Journal, ⋯) as in the artboard.
.camps--desktop .camps__row :deep(.table__actions),
.camps--tablet .camps__row :deep(.table__actions) {
  flex-direction: row;
  align-items: center;
}

.camps__empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 18px;

  h3 {
    margin: 0;
    font-family: var(--font-heading);
    font-size: 18px;
  }

  p {
    margin: 0;
    font-size: 13px;
    color: var(--panel-soft);
  }
}

// --- Rail ---
.rail-card {
  --accent-text: var(--accent-ink);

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

.rail-card__count {
  font-size: 11px;
  font-weight: 700;
  color: var(--on-accent);
  background: var(--accent);
  border-radius: 999px;
  padding: 2px 8px;
}

.rail-card__note {
  margin: 5px 0 11px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--panel-muted);
}

.invite {
  padding-top: 10px;
  border-top: 1px solid var(--panel-line);

  & + & {
    margin-top: 12px;
  }

  p {
    margin: 4px 0 10px;
    font-size: 12px;
    line-height: 1.45;
    color: var(--panel-muted);
  }
}

.invite__title {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;

  b {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .badge {
    flex: none;
  }
}

.invite__actions {
  display: flex;
  gap: 8px;

  .btn {
    flex: 1 1 0;
    justify-content: center;
  }
}

.join {
  display: flex;
  flex-direction: column;
  gap: 9px;

  .btn {
    justify-content: center;
  }
}

.join__err {
  margin: 0;
  font-size: 12px;
  color: var(--panel-danger-ink, var(--danger-text));
}

.seat {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 0;
  border-top: 1px solid var(--panel-line);

  &:first-of-type {
    margin-top: 9px;
  }

  .btn {
    justify-content: center;
  }
}

.seat__text {
  display: flex;
  flex-direction: column;
  gap: 2px;

  span {
    font-size: 12px;
    color: var(--panel-soft);
  }
}

// The bar's New campaign is teleported out of the page, so it's sized by its own class
// (it only renders on tablet and phone).
.camps__barbtn {
  min-height: 44px;
}

// --- Tablet and phone ---
.camps--tablet,
.camps--phone {
  .btn,
  .input {
    min-height: 44px;
  }

  :deep(.umenu__btn) {
    width: 44px;
    min-height: 44px;
  }
}

// Tablet: the list full width, the rail's cards in a row beneath it (CampsTablet).
.camps--tablet {
  .camps__grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .camps__rail {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    align-items: start;
  }
}

.camps--phone {
  padding: 14px 14px 24px;
  gap: 14px;

  .camps__head h1 {
    font-size: 20px;
  }

  .camps__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
