<script setup lang="ts">
import { onMounted, ref } from 'vue';
import CareLog from '@/components/CareLog.vue';
import { api, type Settings } from '@/lib/api';
import { errorMessage } from '@/lib/utils';

type NumericKey = 'halfLifeDays' | 'fadeThreshold' | 'patternThreshold';

const settings = ref<Settings | null>(null);
const error = ref('');

const fields: Array<{
  key: NumericKey;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}> = [
  {
    key: 'halfLifeDays',
    label: 'Halbwertszeit',
    hint: 'So lange dauert es, bis eine ungenutzte Erinnerung die Hälfte ihrer Stärke verliert.',
    min: 1,
    max: 365,
    step: 1,
    format: (v) => (v === 1 ? '1 Tag' : `${v} Tage`),
  },
  {
    key: 'fadeThreshold',
    label: 'Verblasst unter',
    hint: 'Schwächere Erinnerungen findet die KI nicht mehr. Gelöscht werden sie nicht.',
    min: 0.05,
    max: 0.8,
    step: 0.05,
    format: (v) => `${Math.round(v * 100)} %`,
  },
  {
    key: 'patternThreshold',
    label: 'Zusammenfassen ab',
    hint: 'So oft muss sich Ähnliches wiederholen, bis Mnemo die KI bittet, daraus eine Erinnerung zu machen.',
    min: 2,
    max: 10,
    step: 1,
    format: (v) => `${v} Wiederholungen`,
  },
];

onMounted(async () => {
  try {
    settings.value = await api.settings();
  } catch (err) {
    error.value = errorMessage(err);
  }
});

async function save(key: NumericKey) {
  error.value = '';
  try {
    await api.updateSettings({ [key]: settings.value![key] });
  } catch (err) {
    error.value = `Nicht gespeichert: ${errorMessage(err)}`;
  }
}
</script>

<template>
  <h1 class="mb-8 text-xl font-semibold tracking-tight">Pflege</h1>
  <CareLog />

  <h2 class="mt-12 border-t pt-8 font-medium">Vergessen</h2>
  <p class="text-sm text-muted">Ungenutztes verblasst, Abgerufenes bleibt. Änderungen gelten sofort.</p>

  <div v-if="settings" class="mt-8 space-y-10">
    <div v-for="f in fields" :key="f.key">
      <div class="flex items-baseline justify-between gap-4">
        <label :for="f.key" class="font-medium">{{ f.label }}</label>
        <output :for="f.key" class="tabular-nums">{{ f.format(settings[f.key]) }}</output>
      </div>
      <input
        :id="f.key"
        v-model.number="settings[f.key]"
        type="range"
        :min="f.min"
        :max="f.max"
        :step="f.step"
        :aria-describedby="`${f.key}-hint`"
        class="my-3 block w-full"
        @change="save(f.key)"
      />
      <p :id="`${f.key}-hint`" class="text-sm text-muted">{{ f.hint }}</p>
    </div>
  </div>
  <p v-if="error" role="alert" class="mt-6 text-sm text-danger">{{ error }}</p>
</template>
