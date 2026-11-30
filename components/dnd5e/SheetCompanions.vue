<script setup lang="ts">
// The 5e sheet's Companions & summons panel (useDnd5eSummons, utils/dnd5eSummons.ts): a stat
// card for each one out (HP bar with − / +, AC, Speed, saves, attacks with their bonus and
// damage, its other actions with their uses, what it can't be hurt by, how it acts and when it
// ends), the option it took (Skeletal, Beast of the Sky) and its picks, Command / attack buttons
// that pay your Bonus Action or one of your attacks on the turn, a Multiattack button per routine,
// "Used this turn" on a spirit the spell lets affect a creature once a turn, Reassert control on
// Create Undead's creatures, the features' tricks (no
// Concentration, Illusion, splitting), Dismiss, Slain and Revive, and the look (name, image or
// animal). Below, the companions the hero's features make and the summoning spells it knows,
// each with the option the next one takes. Hidden when the hero has none of either.
import type { Dnd5eSummonActionView, Dnd5eSummonView } from '~/utils/dnd5eSummons'
import { levelName } from '~/utils/dnd5eSpells'
import { sign } from '~/utils/dice'

const {
  canEdit,
  views,
  makers,
  spells,
  casting,
  resultFor,
  why,
  actWhy,
  make,
  cast,
  setNext,
  attack,
  multiattack,
  reassertWith,
  reassert,
  act,
  hp,
  slay,
  dismiss,
  revive,
  kind,
  pick,
  mods,
  tricks,
  trick,
  typed,
  kindsOf,
} = useDnd5eSummons()

const shown = computed(() => views.value.length || makers.value.length || spells.value.length)
const customizing = ref('')

function hpTone(v: Dnd5eSummonView): '' | 'accent' | 'danger' {
  const { hp, hpMax } = v.summon
  return hp <= 0 ? 'danger' : hp <= hpMax / 2 ? 'danger' : 'accent'
}

const COST: Record<Dnd5eSummonActionView['cost'], string> = {
  action: 'Its action',
  bonus: 'Its Bonus Action',
  reaction: 'Its Reaction',
  trait: 'On a hit',
  effect: 'When it triggers',
}

function commandLabel(v: Dnd5eSummonView): string {
  if (v.command === 'bonus') return 'Command · Bonus Action'
  if (v.command === 'action') return 'Command · Magic action'
  if (v.def.spirit) return 'Roll it'
  if (v.def.acts === 'own-turn') return 'Attack (its turn)'
  return 'Attack'
}

function toggleMod(v: Dnd5eSummonView, name: string, on: boolean) {
  const now = v.summon.picks?.mods ?? []
  const next = on ? [...now, name].slice(-mods.value.count) : now.filter((x) => x !== name)
  pick(v, 'mods', next)
}

const castOption = (key: string, slug: string) => {
  const ref = casting?.spells.value.find((r) => r.slug === slug)
  if (ref && casting) casting.choose(ref, key)
}
</script>

<template>
  <section v-if="shown" class="panel stack" aria-labelledby="d5-comp-h">
    <UiFold name="Companions" />
    <div class="title-help">
      <h2 id="d5-comp-h">Companions &amp; summons</h2>
      <UiHelp
        label="About companions and summons"
        text="Creatures your features and spells make. Their numbers follow your level, Proficiency Bonus and modifiers, or the spell's level. A companion that acts on your turn only Dodges until you command it with a Bonus Action (some can take one of your attacks instead); a spirit takes its turn right after yours and follows your orders for free, once a round. Spells end them with your Concentration; rests and the end of combat end the short-lived ones. Seat them in the GM's initiative with Sync summons."
      />
    </div>

    <article
      v-for="v in views"
      :key="v.summon.id"
      class="tile comp"
      :class="{ 'comp--down': v.down }"
    >
      <header class="comp__head">
        <UiAvatar
          :name="v.summon.name"
          :portrait-path="v.summon.portrait ?? null"
          :beast="v.summon.beast ?? null"
          :size="48"
        />
        <div class="comp__who">
          <strong>{{ v.summon.name }}<span v-if="v.down" class="comp__state"> · down</span></strong>
          <span v-if="v.oncePerTurn && v.usedThisTurn" class="badge badge--outline"
            >Used this turn</span
          >
          <small class="muted">
            {{ v.line
            }}<template v-if="v.summon.level"> · {{ levelName(v.summon.level) }}</template>
          </small>
        </div>
        <button
          v-if="canEdit"
          type="button"
          class="btn btn--quiet btn--sm"
          :aria-expanded="customizing === v.summon.def"
          :aria-label="`Name and picture for ${v.summon.name}`"
          @click="customizing = customizing === v.summon.def ? '' : v.summon.def"
        >
          {{ customizing === v.summon.def ? 'Done' : 'Customize' }}
        </button>
      </header>

      <div class="comp__stats">
        <span v-if="v.summon.ac"><b>AC</b> {{ v.summon.ac }}</span>
        <span v-if="v.speed"><b v-if="!v.def.spirit">Speed</b> {{ v.speed }}</span>
        <span v-if="v.saves.length" class="comp__saves">
          <b>Saves</b>
          <span v-for="x in v.saves" :key="x.ability">{{ x.ability }} {{ sign(x.bonus) }}</span>
        </span>
      </div>

      <div v-if="v.summon.hpMax" class="comp__hp">
        <button
          type="button"
          class="step step--xs"
          :aria-label="`${v.summon.name} takes 1 damage`"
          :disabled="!canEdit || v.down"
          @click="hp(v, -1)"
        >
          −
        </button>
        <SheetHpBar
          class="comp__bar"
          :hp="v.summon.hp"
          :max="v.summon.hpMax"
          :temp="v.summon.tempHp ?? 0"
          :tone="hpTone(v)"
          :disabled="!canEdit || v.down"
          @change="hp(v, $event)"
        />
        <button
          type="button"
          class="step step--xs"
          :aria-label="`${v.summon.name} heals 1`"
          :disabled="!canEdit || v.down || v.summon.hp >= v.summon.hpMax"
          @click="hp(v, 1)"
        >
          +
        </button>
        <span class="comp__hpn" aria-live="polite"
          >{{ v.summon.hp }}/{{ v.summon.hpMax
          }}<template v-if="v.summon.tempHp"> +{{ v.summon.tempHp }}</template></span
        >
      </div>

      <div
        v-if="
          v.def.kinds?.length ||
          v.def.id === 'summon-dragon' ||
          (v.def.id === 'reanimated-companion' && mods.count)
        "
        class="comp__picks"
      >
        <label v-if="v.def.kinds?.length" class="field">
          <span class="caps">{{ v.def.kindLabel ?? 'Option' }}</span>
          <select
            class="input input--sm"
            :value="v.summon.kind"
            :disabled="!canEdit"
            @change="kind(v, ($event.target as HTMLSelectElement).value)"
          >
            <option v-for="k in kindsOf(v)" :key="k.name" :value="k.name">
              {{ k.name }}
            </option>
          </select>
        </label>
        <label v-if="v.def.id === 'summon-dragon'" class="field">
          <span class="caps">Shared Resistance</span>
          <select
            class="input input--sm"
            :value="v.summon.picks?.share?.[0] ?? ''"
            :disabled="!canEdit"
            @change="pick(v, 'share', [($event.target as HTMLSelectElement).value].filter(Boolean))"
          >
            <option value="">None picked</option>
            <option v-for="r in v.def.resist" :key="r" :value="r">{{ r }}</option>
          </select>
        </label>
        <fieldset v-if="v.def.id === 'reanimated-companion' && mods.count" class="comp__mods">
          <legend class="caps">Modifications ({{ mods.count }})</legend>
          <label v-for="o in mods.options" :key="o" class="check">
            <input
              type="checkbox"
              :checked="v.summon.picks?.mods?.includes(o)"
              :disabled="!canEdit"
              @change="toggleMod(v, o, ($event.target as HTMLInputElement).checked)"
            />
            {{ o }}
          </label>
        </fieldset>
      </div>

      <ul v-if="v.attacks.length" class="comp__list" aria-label="Attacks">
        <li v-for="a in v.attacks" :key="a.key" class="comp__row">
          <div class="comp__line">
            <strong>{{ a.name }}</strong>
            <span class="muted">{{ a.how }}</span>
            <span class="badge badge--outline">{{
              a.bonus !== null ? `${sign(a.bonus)} to hit` : `DC ${a.dc} ${a.save ?? ''}`
            }}</span>
            <span
              >{{ a.damage }}<template v-if="a.times > 1"> · ×{{ a.times }}</template></span
            >
          </div>
          <small v-if="a.onHit" class="muted">{{ a.onHit }}</small>
          <div v-if="canEdit" class="comp__btns">
            <button
              v-if="v.command !== 'none'"
              type="button"
              class="btn btn--sm btn--wrap"
              :disabled="!!why(v)"
              :title="why(v) || undefined"
              @click="attack(v, a.key)"
            >
              {{ why(v) || commandLabel(v) }}
            </button>
            <button
              v-if="v.attackSwap && a.bonus !== null"
              type="button"
              class="btn btn--ghost btn--sm btn--wrap"
              :disabled="!!why(v, true)"
              :title="why(v, true) || 'In place of one attack of your Attack action'"
              @click="attack(v, a.key, true)"
            >
              {{ why(v, true) || 'With one of your attacks' }}
            </button>
          </div>
        </li>
      </ul>
      <div v-if="canEdit && v.multiattacks.length && v.command !== 'none'" class="comp__btns">
        <button
          v-for="r in v.multiattacks"
          :key="r.label"
          type="button"
          class="btn btn--sm btn--wrap"
          :disabled="!!why(v)"
          :title="why(v) || undefined"
          @click="multiattack(v, r.keys)"
        >
          {{ why(v) || `Multiattack: ${r.label}` }}
        </button>
      </div>
      <p v-if="typed.prompt(`summon:${v.summon.id}`)" class="small">
        {{ typed.prompt(`summon:${v.summon.id}`) }}
      </p>

      <ul v-if="v.actions.length" class="comp__list" aria-label="Other actions">
        <li v-for="a in v.actions" :key="a.key" class="comp__row">
          <div class="comp__line">
            <strong>{{ a.name }}</strong>
            <span class="muted">{{ COST[a.cost] }}</span>
            <span v-if="a.max !== undefined" class="badge badge--outline"
              >{{ a.left }}/{{ a.max }}</span
            >
            <span v-if="a.roll">{{ a.roll }}</span>
          </div>
          <small class="muted">{{ a.text }}</small>
          <div v-if="canEdit && a.cost !== 'reaction'" class="comp__btns">
            <button
              type="button"
              class="btn btn--ghost btn--sm btn--wrap"
              :disabled="!!actWhy(v, a)"
              :title="actWhy(v, a) || undefined"
              @click="act(v, a.key)"
            >
              {{ actWhy(v, a) || `Use ${a.name}` }}
            </button>
          </div>
        </li>
      </ul>

      <details class="comp__more">
        <summary>Traits and rules</summary>
        <p class="small"><strong>In combat.</strong> {{ v.acts }}</p>
        <p class="small"><strong>Ends.</strong> {{ v.ends }}</p>
        <p v-if="v.revive" class="small"><strong>Back from 0 HP.</strong> {{ v.revive }}</p>
        <p v-for="d in v.defenses" :key="d" class="small">{{ d }}.</p>
        <p v-for="t in v.traits" :key="t.name" class="small">
          <strong>{{ t.name }}.</strong> {{ t.text }}
        </p>
        <p v-for="n in v.notes" :key="n" class="small">{{ n }}</p>
        <p class="small muted">{{ v.def.source }}{{ v.def.page ? `, p. ${v.def.page}` : '' }}</p>
      </details>

      <div v-if="canEdit" class="comp__foot">
        <button
          v-if="tricks(v).noConcentration"
          type="button"
          class="btn btn--ghost btn--sm"
          @click="trick(v, 'noConcentration')"
        >
          Without Concentration
        </button>
        <button
          v-if="tricks(v).illusion"
          type="button"
          class="btn btn--ghost btn--sm"
          @click="trick(v, 'illusion')"
        >
          Cast as an Illusion
        </button>
        <button
          v-if="tricks(v).split"
          type="button"
          class="btn btn--ghost btn--sm"
          @click="trick(v, 'split')"
        >
          Split in two
        </button>
        <button
          v-if="v.def.id === 'create-undead'"
          type="button"
          class="btn btn--ghost btn--sm"
          :disabled="!reassertWith(v)"
          :title="
            reassertWith(v)
              ? `Casts Create Undead with a level ${reassertWith(v)} slot: they obey you for another 24 hours`
              : 'No spell slot left that controls them'
          "
          @click="reassert(v)"
        >
          Reassert control
        </button>
        <button v-if="v.down && v.revive" type="button" class="btn btn--sm" @click="revive(v)">
          Revive
        </button>
        <button
          v-else-if="v.summon.hpMax"
          type="button"
          class="btn btn--quiet btn--sm comp__danger"
          :aria-label="`${v.summon.name} is slain`"
          @click="slay(v)"
        >
          Slain
        </button>
        <button
          type="button"
          class="btn btn--quiet btn--sm comp__danger"
          :aria-label="`Dismiss ${v.summon.name}`"
          @click="dismiss(v)"
        >
          Dismiss
        </button>
      </div>
      <p v-if="resultFor(`summon:${v.summon.id}`)" class="roll-status" role="status">
        {{ resultFor(`summon:${v.summon.id}`) }}
      </p>
      <Dnd5eSummonLook v-if="customizing === v.summon.def" :def-id="v.summon.def" />
    </article>
    <p v-if="!views.length" class="small muted">Nothing summoned right now.</p>

    <div v-if="makers.length" class="stack" style="gap: 8px">
      <span class="caps">From your features</span>
      <div v-for="m in makers" :key="m.def.id" class="tile comp comp--make">
        <div class="comp__line">
          <strong>{{ m.def.name }}</strong>
          <span class="muted">{{ m.out }}/{{ m.cap }} out</span>
        </div>
        <small class="muted">{{ m.def.summary }}</small>
        <div v-if="canEdit" class="comp__btns">
          <label v-if="m.kinds.length" class="sr-only" :for="`make-${m.def.id}`">
            {{ m.def.kindLabel ?? 'Option' }}
          </label>
          <select
            v-if="m.kinds.length"
            :id="`make-${m.def.id}`"
            class="input input--sm"
            :value="m.next || m.kinds[0]?.name"
            @change="setNext(m.def.id, ($event.target as HTMLSelectElement).value)"
          >
            <option v-for="k in m.kinds" :key="k.name" :value="k.name">{{ k.name }}</option>
          </select>
          <button
            type="button"
            class="btn btn--sm btn--wrap"
            :disabled="!!m.why"
            :title="m.why || undefined"
            @click="make(m.def)"
          >
            {{
              m.why ||
              `${m.out ? 'Make a new one' : 'Make it'}${m.def.make?.cost === 'magic' ? ' · Magic action' : ''}`
            }}
          </button>
          <button
            v-if="m.def.make?.slot && m.why === 'None left'"
            type="button"
            class="btn btn--ghost btn--sm btn--wrap"
            :disabled="!!m.slotWhy"
            :title="m.slotWhy || undefined"
            @click="make(m.def, 'slot')"
          >
            {{ m.slotWhy || 'With a spell slot' }}
          </button>
        </div>
        <p v-if="resultFor(`make:${m.def.id}`)" class="roll-status" role="status">
          {{ resultFor(`make:${m.def.id}`) }}
        </p>
      </div>
    </div>

    <div v-if="spells.length" class="stack" style="gap: 8px">
      <span class="caps">Summoning spells</span>
      <div v-for="sp in spells" :key="sp.def.id" class="tile comp comp--make">
        <div class="comp__line">
          <strong>{{ sp.ref?.name ?? sp.def.name }}</strong>
          <span class="muted">{{ sp.def.name }}</span>
        </div>
        <small class="muted">{{ sp.def.summary }}</small>
        <div v-if="canEdit && sp.ref && casting" class="comp__btns">
          <label v-if="sp.kinds.length" class="sr-only" :for="`next-${sp.def.id}`">
            {{ sp.def.kindLabel ?? 'Option' }}
          </label>
          <select
            v-if="sp.kinds.length"
            :id="`next-${sp.def.id}`"
            class="input input--sm"
            :value="sp.next || sp.kinds[0]?.name"
            @change="setNext(sp.def.id, ($event.target as HTMLSelectElement).value)"
          >
            <option v-for="k in sp.kinds" :key="k.name" :value="k.name">{{ k.name }}</option>
          </select>
          <label class="sr-only" :for="`slot-${sp.def.id}`">Cast with</label>
          <select
            v-if="casting.options(sp.ref).length > 1"
            :id="`slot-${sp.def.id}`"
            class="input input--sm"
            :value="casting.option(sp.ref)?.key"
            @change="castOption(($event.target as HTMLSelectElement).value, sp.ref.slug)"
          >
            <option v-for="o in casting.options(sp.ref)" :key="o.key" :value="o.key">
              {{ o.label }}
            </option>
          </select>
          <button
            type="button"
            class="btn btn--sm btn--wrap"
            :disabled="!!casting.why(sp.ref)"
            :title="casting.why(sp.ref) || undefined"
            @click="cast(sp.ref)"
          >
            {{ casting.why(sp.ref) || 'Cast' }}
          </button>
        </div>
        <p v-if="sp.ref && resultFor(`spell:${sp.ref.slug}`)" class="roll-status" role="status">
          {{ resultFor(`spell:${sp.ref.slug}`) }}
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped lang="scss">
.comp {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
}

.comp--down {
  opacity: 0.75;
}

.comp__head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.comp__who {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;

  strong {
    overflow-wrap: anywhere;
  }
}

.comp__state {
  color: var(--danger);
}

.comp__stats {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  font-size: 13px;

  b {
    font-weight: 700;
    color: var(--page-muted);
    margin-right: 2px;
  }
}

.comp__saves {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px 8px;
  font-variant-numeric: tabular-nums;
}

.comp__hp {
  display: flex;
  align-items: center;
  gap: 8px;
}

.comp__bar {
  flex: 1 1 auto;
  min-width: 0;
}

.comp__hpn {
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.comp__picks {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
}

.comp__mods {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  border: 0;
  margin: 0;
  padding: 0;

  legend {
    width: 100%;
    padding: 0;
    margin-bottom: 4px;
  }

  .check {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
  }
}

.comp__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.comp__row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 0;
  border-top: 1px solid var(--track);
}

.comp__line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
  font-size: 14px;
}

.comp__btns,
.comp__foot {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.comp__danger {
  color: var(--danger);
}

.comp__more {
  font-size: 13px;

  summary {
    cursor: pointer;
    color: var(--page-muted);
  }

  p {
    margin: 6px 0 0;
  }
}
</style>
