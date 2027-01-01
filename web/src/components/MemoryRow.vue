<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import UiButton from './UiButton.vue';
import ConfirmButton from './ConfirmButton.vue';
import { api, AREAS, areaLabel, type Area, type MemoryItem } from '@/lib/api';
import { errorMessage, formatDate, formatRelative } from '@/lib/utils';

const props = defineProps<{ memory: MemoryItem; open: boolean; showIdentifier: boolean }>();
const emit = defineEmits<{ toggle: []; changed: [] }>();

const previous = ref<MemoryItem[]>([]);
const supersededBy = ref<MemoryItem | null>(null);
const busy = ref(false);
const error = ref('');

const percent = computed(() => Math.round(props.memory.effectiveStrength * 100));

// Die Schrift verblasst mit der Erinnerung, bleibt aber lesbar.
const ink = computed(() => ({
  color: `color-mix(in srgb, var(--fg) ${percent.value}%, var(--muted))`,
}));

const origin = computed(() => {
  if (props.memory.source === 'pattern') return `Muster, ${props.memory.patternCount}× beobachtet`;
  const who = props.memory.source === 'agent' ? 'Annahme der KI' : 'Von dir';
  return props.memory.patternCount > 1 ? `${who}, ${props.memory.patternCount}× gehört` : who;
});

watch(
  () => [props.open, props.memory.updatedAt],
  async () => {
    if (!props.open) return;
    try {
      const res = await api.memory(props.memory.id);
      previous.value = res.previous;
      supersededBy.value = res.supersededBy;
    } catch (err) {
      error.value = errorMessage(err);
    }
  },
  { immediate: true },
);

async function run(action: () => Promise<unknown>) {
  busy.value = true;
  error.value = '';
  try {
    await action();
    emit('changed');
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <li class="border-b">
    <button
      type="button"
      class="flex w-full items-baseline gap-6 py-4 text-left"
      :aria-expanded="open"
      @click="emit('toggle')"
    >
      <span class="min-w-0 flex-1">
        <span class="block wrap-break-word" :class="{ 'line-through': memory.status === 'superseded' }" :style="ink">
          {{ memory.content }}
        </span>
        <span class="mt-0.5 block text-[13px] text-muted">
          <template v-if="showIdentifier">{{ memory.identifier }} · </template><template v-if="memory.pinned">Immer dabei · </template><template v-if="memory.source === 'pattern'">Muster · </template>{{ areaLabel(memory.area) }} ·
          {{ formatRelative(memory.updatedAt) }}
        </span>
      </span>
      <span class="text-[13px] text-muted tabular-nums" :aria-label="`Stärke ${percent} Prozent`">{{ percent }} %</span>
    </button>

    <div v-if="open" class="pb-6 text-sm">
      <dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
        <dt class="text-muted"><label :for="`area-${memory.id}`">Bereich</label></dt>
        <dd>
          <select
            :id="`area-${memory.id}`"
            :value="memory.area ?? ''"
            :disabled="busy"
            class="-ml-1 bg-bg"
            @change="(e) => run(() => api.setArea(memory.id, (e.target as HTMLSelectElement).value as Area))"
          >
            <option v-if="!memory.area" value="" disabled>Nicht einsortiert</option>
            <option v-for="a in AREAS" :key="a.id" :value="a.id">{{ a.label }}</option>
          </select>
        </dd>
        <dt class="text-muted">Thema</dt>
        <dd>{{ memory.category }}</dd>
        <dt class="text-muted">Herkunft</dt>
        <dd>{{ origin }}</dd>
        <template v-if="memory.client">
          <dt class="text-muted">Gespeichert von</dt>
          <dd class="wrap-break-word">{{ memory.client }}</dd>
        </template>
        <template v-if="memory.rawText !== memory.content">
          <dt class="text-muted">Original</dt>
          <dd class="wrap-break-word">{{ memory.rawText }}</dd>
        </template>
        <dt class="text-muted">Gespeichert am</dt>
        <dd>{{ formatDate(memory.createdAt) }}</dd>
        <dt class="text-muted">Abgerufen</dt>
        <dd>{{ memory.accessCount ? `${memory.accessCount}×, zuletzt ${formatRelative(memory.lastAccessedAt)}` : 'Noch nie' }}</dd>
        <template v-if="memory.validTo">
          <dt class="text-muted">Galt bis</dt>
          <dd class="wrap-break-word">
            {{ formatDate(memory.validTo) }}<template v-if="memory.changeReason">. {{ memory.changeReason }}</template>
          </dd>
        </template>
        <template v-if="supersededBy">
          <dt class="text-muted">Ersetzt durch</dt>
          <dd class="wrap-break-word">{{ supersededBy.content }}</dd>
        </template>
        <template v-if="previous.length">
          <dt class="text-muted">Vorher</dt>
          <dd>
            <p v-for="p in previous" :key="p.id" class="wrap-break-word">
              {{ p.content }} <span class="text-muted">(bis {{ formatDate(p.validTo ?? p.updatedAt) }}<template v-if="p.changeReason">, {{ p.changeReason }}</template>)</span>
            </p>
          </dd>
        </template>
      </dl>

      <div class="mt-5 flex flex-wrap gap-2">
        <UiButton v-if="memory.status !== 'superseded' && !memory.pinned" :disabled="busy" @click="run(() => api.reinforce(memory.id))">
          Auffrischen
        </UiButton>
        <UiButton
          v-if="memory.status !== 'superseded'"
          :disabled="busy"
          @click="run(() => api.pin(memory.id, !memory.pinned))"
        >
          {{ memory.pinned ? 'Nicht mehr immer mitgeben' : 'Immer mitgeben' }}
        </UiButton>
        <UiButton
          v-if="previous.length && memory.status !== 'superseded'"
          :disabled="busy"
          @click="run(() => api.deleteMemory(memory.id, true))"
        >
          Vorherige wiederherstellen
        </UiButton>
        <UiButton
          v-if="memory.status === 'superseded' && !supersededBy"
          :disabled="busy"
          @click="run(() => api.reactivate(memory.id))"
        >
          Wieder aktivieren
        </UiButton>
        <ConfirmButton
          label="Löschen"
          confirm="Endgültig löschen?"
          :disabled="busy"
          @confirm="run(() => api.deleteMemory(memory.id))"
        />
      </div>
      <p v-if="error" role="alert" class="mt-3 text-danger">{{ error }}</p>
    </div>
  </li>
</template>
