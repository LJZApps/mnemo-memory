<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Search } from 'lucide-vue-next';
import MemoryRow from '@/components/MemoryRow.vue';
import OpenRow from '@/components/OpenRow.vue';
import UiButton from '@/components/UiButton.vue';
import { api, AREAS, type Area, type Handoff, type MemoryItem, type MemoryStatus, type Reminder } from '@/lib/api';
import { errorMessage } from '@/lib/utils';

const items = ref<MemoryItem[] | null>(null);
const openItems = ref<Array<Handoff | Reminder>>([]);
const error = ref('');
const query = ref('');
const identifier = ref('');
const area = ref<Area | 'none' | ''>('');
type Tab = MemoryStatus | 'open';
const status = ref<Tab>('current');
const openId = ref<string | null>(null);

const tabs: Array<{ value: Tab; label: string; empty: string }> = [
  { value: 'current', label: 'Aktiv', empty: 'Keine aktiven Erinnerungen.' },
  { value: 'open', label: 'Offen', empty: 'Keine Übergaben und keine Notizen, die auf ihr Thema warten.' },
  { value: 'faded', label: 'Verblasst', empty: 'Nichts ist verblasst.' },
  { value: 'superseded', label: 'Früher', empty: 'Hier landet, was nicht mehr stimmt.' },
];

const hasUnsorted = computed(() => (items.value ?? []).some((m) => m.area === null && m.status !== 'superseded'));
const identifiers = computed(() => 
  [...new Set([...(items.value ?? []).map((m) => m.identifier), ...openItems.value.map((o) => o.space)])].sort(),
);

const matching = computed(() => {
  const q = query.value.trim().toLowerCase();
  return (items.value ?? []).filter(
    (m) =>
      (!identifier.value || m.identifier === identifier.value) &&
      (!area.value || (m.area ?? 'none') === area.value) &&
      (!q || `${m.content} ${m.rawText} ${m.category} ${m.identifier}`.toLowerCase().includes(q)),
  );
});
const visible = computed(() => matching.value.filter((m) => m.status === status.value));
const matchingOpen = computed(() => {
  const q = query.value.trim().toLowerCase();
  return openItems.value.filter(
    (o) =>
      (!identifier.value || o.space === identifier.value) &&
      (!q || ('title' in o ? `${o.title} ${o.state} ${o.nextStep}` : `${o.cue} ${o.content}`).toLowerCase().includes(q)),
  );
});
const count = (value: Tab) =>
  value === 'open' ? matchingOpen.value.length : matching.value.filter((m) => m.status === value).length;

async function load() {
  try {
    const [list, open] = await Promise.all([api.memories(), api.open()]);
    items.value = list.memories;
    openItems.value = [...open.handoffs, ...open.reminders];
    if (!identifiers.value.includes(identifier.value)) identifier.value = '';
    error.value = '';
  } catch (err) {
    error.value = errorMessage(err);
  }
}

// Erinnerungen entstehen außerhalb dieser Seite, also beim Zurückkehren neu laden.
onMounted(() => {
  load();
  window.addEventListener('focus', load);
});
onUnmounted(() => window.removeEventListener('focus', load));
</script>

<template>
  <h1 class="sr-only">Erinnerungen</h1>

  <div v-if="error" role="alert">
    <p class="text-danger">{{ error }}</p>
    <UiButton class="mt-4" @click="load">Erneut versuchen</UiButton>
  </div>

  <div v-else-if="items && !items.length && !openItems.length" class="py-16">
    <p class="text-xl font-semibold tracking-tight">Noch keine Erinnerungen</p>
    <p class="mt-1 max-w-md text-muted">Verbinde eine KI. Was sie sich merkt, erscheint hier.</p>
    <a href="#/verbinden" class="mt-6 inline-flex h-9 items-center rounded-lg bg-fg px-3.5 text-sm font-medium text-bg">
      KI verbinden
    </a>
  </div>

  <template v-else-if="items">
    <div class="flex items-center gap-3 border-b focus-within:border-fg">
      <Search class="size-4 shrink-0 text-muted" aria-hidden="true" />
      <input
        v-model="query"
        type="search"
        placeholder="Suchen"
        aria-label="Erinnerungen durchsuchen"
        class="h-12 min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
      />
      <select v-model="area" aria-label="Bereich" class="h-9 max-w-36 bg-bg text-sm text-muted">
        <option value="">Alle Bereiche</option>
        <option v-for="a in AREAS" :key="a.id" :value="a.id">{{ a.label }}</option>
        <option v-if="hasUnsorted" value="none">Nicht einsortiert</option>
      </select>
      <select
        v-if="identifiers.length > 1"
        v-model="identifier"
        aria-label="Gedächtnis"
        class="h-9 max-w-28 bg-bg text-sm text-muted"
      >
        <option value="">Alle Gedächtnisse</option>
        <option v-for="name in identifiers" :key="name">{{ name }}</option>
      </select>
    </div>

    <div class="mt-5 mb-2 flex flex-wrap gap-x-5 gap-y-1 text-sm" role="group" aria-label="Status">
      <button
        v-for="tab in tabs"
        :key="tab.value"
        type="button"
        class="py-1 transition-colors"
        :class="status === tab.value ? 'font-medium' : 'text-muted hover:text-fg'"
        :aria-pressed="status === tab.value"
        @click="status = tab.value"
      >
        {{ tab.label }} <span class="font-normal text-muted tabular-nums">{{ count(tab.value) }}</span>
      </button>
    </div>

    <ul v-if="status === 'open' && matchingOpen.length">
      <OpenRow
        v-for="o in matchingOpen"
        :key="o.id"
        :item="o"
        :open="openId === o.id"
        @toggle="openId = openId === o.id ? null : o.id"
        @changed="load"
      />
    </ul>
    <ul v-else-if="visible.length">
      <MemoryRow
        v-for="m in visible"
        :key="m.id"
        :memory="m"
        :open="openId === m.id"
        :show-identifier="identifiers.length > 1 && !identifier"
        @toggle="openId = openId === m.id ? null : m.id"
        @changed="load"
      />
    </ul>
    <p v-else class="py-10 text-muted">
      {{ query ? `Keine Treffer für „${query}“.` : tabs.find((t) => t.value === status)!.empty }}
    </p>
  </template>
</template>
