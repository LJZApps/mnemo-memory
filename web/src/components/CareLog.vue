<script setup lang="ts">
import { onMounted, ref } from 'vue';
import UiButton from './UiButton.vue';
import { api, areaLabel, type CareChange, type CareRun } from '@/lib/api';
import { errorMessage, formatRelative } from '@/lib/utils';

const runs = ref<CareRun[] | null>(null);
const error = ref('');
const busy = ref(false);

const verbs: Record<CareChange['action'], string> = {
  merge: 'Zusammengefasst',
  retire: 'Abgelegt',
  sort: 'Einsortiert',
  insight: 'Neuer Zusammenhang',
};

const title = (c: CareChange) => {
  if (c.action === 'sort') {
    const what = c.before.length === 1 ? c.before[0].content : `${c.before.length} Erinnerungen`;
    return `${what} → ${areaLabel(c.area)}`;
  }
  return c.after ?? c.before.map((b) => b.content).join('\n');
};

async function load() {
  try {
    runs.value = (await api.careRuns()).runs.filter((r) => r.changes.length);
  } catch (err) {
    error.value = errorMessage(err);
  }
}
onMounted(load);

async function undo(run: CareRun, index: number) {
  busy.value = true;
  error.value = '';
  try {
    await api.undoCare(run.id, index);
    await load();
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section v-if="runs">
    <h2 class="font-medium">Schlafmodus</h2>
    <p class="text-sm text-muted">
      {{
        runs.length
          ? 'Was deine KI aufgeräumt hat. Alles lässt sich zurücknehmen.'
          : 'Sag einer verbundenen KI „Räum mein Gedächtnis auf“. Was sie ändert, steht dann hier und lässt sich zurücknehmen.'
      }}
    </p>
    <p v-if="error" role="alert" class="mt-3 text-sm text-danger">{{ error }}</p>

    <details v-for="(run, r) in runs" :key="run.id" class="mt-4 border-b pb-4 last:border-0 last:pb-0" :open="r === 0">
      <summary class="text-sm">
        {{ formatRelative(run.finishedAt) }}<template v-if="run.client"> · {{ run.client }}</template> ·
        {{ run.changes.length === 1 ? '1 Änderung' : `${run.changes.length} Änderungen` }}
      </summary>
      <ul class="mt-3 space-y-5">
        <li v-for="(c, i) in run.changes" :key="i" class="flex items-start gap-4">
          <div class="min-w-0 flex-1" :class="{ 'text-muted': c.undone }">
            <p class="text-[13px] text-muted">{{ verbs[c.action] }}<template v-if="c.undone"> · zurückgenommen</template></p>
            <p class="wrap-break-word whitespace-pre-line">{{ title(c) }}</p>
            <p class="text-sm text-muted">{{ c.reason }}</p>
            <details v-if="c.action !== 'retire' && (c.action !== 'sort' || c.before.length > 1)" class="mt-1 text-sm text-muted">
              <summary>{{ c.action === 'sort' ? 'Alle anzeigen' : 'Woraus?' }}</summary>
              <p v-for="b in c.before" :key="b.id" class="mt-1.5 wrap-break-word">{{ b.content }}</p>
            </details>
          </div>
          <UiButton v-if="!c.undone" :disabled="busy" @click="undo(run, i)">Zurücknehmen</UiButton>
        </li>
      </ul>
    </details>
  </section>
</template>
