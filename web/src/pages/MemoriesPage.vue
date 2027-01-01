<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Search } from 'lucide-vue-next';
import MemoryRow from '@/components/MemoryRow.vue';
import UiButton from '@/components/UiButton.vue';
import { api, type MemoryItem, type MemoryStatus } from '@/lib/api';
import { errorMessage } from '@/lib/utils';

const items = ref<MemoryItem[] | null>(null);
const error = ref('');
const query = ref('');
const identifier = ref('');
const status = ref<MemoryStatus>('current');
const openId = ref<string | null>(null);

const tabs: Array<{ value: MemoryStatus; label: string; empty: string }> = [
  { value: 'current', label: 'Aktiv', empty: 'Keine aktiven Erinnerungen.' },
  { value: 'faded', label: 'Verblasst', empty: 'Nichts ist verblasst.' },
  { value: 'superseded', label: 'Ersetzt', empty: 'Nichts wurde ersetzt.' },
];

const identifiers = computed(() => [...new Set((items.value ?? []).map((m) => m.identifier))].sort());

const matching = computed(() => {
  const q = query.value.trim().toLowerCase();
  return (items.value ?? []).filter(
    (m) =>
      (!identifier.value || m.identifier === identifier.value) &&
      (!q || `${m.content} ${m.rawText} ${m.category} ${m.identifier}`.toLowerCase().includes(q)),
  );
});
const visible = computed(() => matching.value.filter((m) => m.status === status.value));
const count = (value: MemoryStatus) => matching.value.filter((m) => m.status === value).length;

async function load() {
  try {
    items.value = (await api.memories()).memories;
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

  <div v-else-if="items && !items.length" class="py-16">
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
      <select
        v-if="identifiers.length > 1"
        v-model="identifier"
        aria-label="Gedächtnis"
        class="h-9 max-w-40 bg-bg text-sm text-muted"
      >
        <option value="">Alle Gedächtnisse</option>
        <option v-for="name in identifiers" :key="name">{{ name }}</option>
      </select>
    </div>

    <div class="mt-5 mb-2 flex gap-5 text-sm" role="group" aria-label="Status">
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

    <ul v-if="visible.length">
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
