<script setup lang="ts">
import { onMounted, ref } from 'vue';
import ConfirmButton from './ConfirmButton.vue';
import { api, AREAS, type Area, type ConnectedApp } from '@/lib/api';
import { errorMessage } from '@/lib/utils';

const apps = ref<ConnectedApp[]>([]);
const openApp = ref('');
const error = ref('');

const id = (app: ConnectedApp) => `${app.space}/${app.name}`;
const has = (app: ConnectedApp, area: Area) => app.areas === null || app.areas.includes(area);

function summary(app: ConnectedApp) {
  if (app.areas === null) return 'Sieht alles';
  if (!app.areas.length) return 'Sieht nichts';
  return AREAS.filter((a) => has(app, a.id))
    .map((a) => a.label)
    .join(', ');
}

async function run(action: () => Promise<unknown>) {
  error.value = '';
  try {
    await action();
    apps.value = (await api.apps()).apps;
  } catch (err) {
    error.value = errorMessage(err);
  }
}

onMounted(() => run(async () => {}));

const toggle = (app: ConnectedApp, area: Area) =>
  run(() =>
    api.setAppAreas(
      app,
      AREAS.map((a) => a.id).filter((a) => (a === area ? !has(app, a) : has(app, a))),
    ),
  );
</script>

<template>
  <section v-if="apps.length || error" class="mt-12 border-t pt-8">
    <h2 class="font-medium">Verbundene Apps</h2>
    <p class="text-sm text-muted">Jede App sieht nur die Bereiche, die du freigibst.</p>
    <ul class="mt-4">
      <li v-for="app in apps" :key="id(app)" class="border-b last:border-0">
        <button
          type="button"
          class="block w-full py-3 text-left"
          :aria-expanded="openApp === id(app)"
          @click="openApp = openApp === id(app) ? '' : id(app)"
        >
          <span class="block wrap-break-word">{{ app.name }}</span>
          <span class="block text-[13px] text-muted">
            <template v-if="app.space !== 'default'">Gedächtnis „{{ app.space }}“ · </template>{{ summary(app) }}
          </span>
        </button>
        <div v-if="openApp === id(app)" class="pb-5">
          <div class="grid gap-x-6 sm:grid-cols-2" role="group" :aria-label="`Bereiche für ${app.name}`">
            <label v-for="a in AREAS" :key="a.id" class="flex cursor-pointer items-center gap-2.5 py-1.5 text-sm">
              <input type="checkbox" class="size-4 accent-fg" :checked="has(app, a.id)" @change="toggle(app, a.id)" />
              {{ a.label }}
            </label>
          </div>
          <ConfirmButton
            class="mt-2 -ml-3.5"
            label="Trennen"
            confirm="Wirklich trennen?"
            @confirm="run(() => api.disconnectApp(app))"
          />
        </div>
      </li>
    </ul>
    <p v-if="error" role="alert" class="mt-3 text-sm text-danger">{{ error }}</p>
  </section>
</template>
