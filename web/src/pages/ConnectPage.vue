<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import AppAccess from '@/components/AppAccess.vue';
import ConfirmButton from '@/components/ConfirmButton.vue';
import CopyBlock from '@/components/CopyBlock.vue';
import UiButton from '@/components/UiButton.vue';
import UiSwitch from '@/components/UiSwitch.vue';
import { api, session, type ApiKey, type Settings } from '@/lib/api';
import { clientGuides } from '@/lib/clients';
import { errorMessage, formatDate, formatRelative } from '@/lib/utils';

const { host } = location;
const url = `${location.origin}/mcp`;
const isPublic =
  location.protocol === 'https:' && !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);

const settings = ref<Settings | null>(null);
const keys = ref<ApiKey[]>([]);
const newName = ref('');
const newSpace = ref('');
const secret = ref<string | null>(null);
const selected = ref('muse');
const busy = ref(false);
const error = ref('');

const guides = computed(() =>
  clientGuides(url, settings.value?.enforceApiKeys ? (secret.value ?? 'DEIN_SCHLÜSSEL') : null),
);
const guide = computed(() => guides.value.find((g) => g.id === selected.value)!);

async function run(action: () => Promise<void>) {
  busy.value = true;
  error.value = '';
  try {
    await action();
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}

async function load() {
  const [s, k] = await Promise.all([api.settings(), api.keys()]);
  settings.value = s;
  keys.value = k.keys;
}

onMounted(() => run(load));

const createKey = () =>
  run(async () => {
    secret.value = (await api.createKey(newName.value, newSpace.value)).secret;
    newName.value = '';
    newSpace.value = '';
    await load();
  });

const removeKey = (id: string) =>
  run(async () => {
    await api.deleteKey(id);
    await load();
  });

const setProtection = (enabled: boolean) =>
  run(async () => {
    // Dieser Browser braucht einen gültigen Schlüssel, bevor der Schutz greift.
    if (enabled && !keys.value.some((k) => k.current)) {
      const created = await api.createKey('Weboberfläche');
      session.set(created.secret);
      secret.value = created.secret;
    }
    await api.updateSettings({ enforceApiKeys: enabled });
    await load();
  });
</script>

<template>
  <h1 class="text-xl font-semibold tracking-tight">Verbinden</h1>
  <p class="mt-1 text-muted">Jede KI mit MCP-Unterstützung nutzt dasselbe Gedächtnis über diese Adresse.</p>
  <CopyBlock class="mt-5" :text="url" label="Adresse" />

  <section class="mt-10">
    <div class="flex flex-wrap gap-x-5 gap-y-1 text-sm" role="group" aria-label="KI auswählen">
      <button
        v-for="g in guides"
        :key="g.id"
        type="button"
        class="py-1 transition-colors"
        :class="selected === g.id ? 'font-medium underline decoration-2 underline-offset-8' : 'text-muted hover:text-fg'"
        :aria-pressed="selected === g.id"
        @click="selected = g.id"
      >
        {{ g.label }}
      </button>
    </div>
    <div class="mt-5 space-y-3">
      <p>{{ guide.text }}</p>
      <CopyBlock v-if="guide.code" :text="guide.code" label="Anleitung" />
      <p v-if="guide.cloud && !isPublic" class="text-sm text-danger">
        {{ guide.label }} läuft in der Cloud und erreicht {{ host }} nicht. Mnemo braucht dafür eine öffentliche
        HTTPS-Adresse.
      </p>
    </div>
  </section>

  <AppAccess />

  <section v-if="settings" class="mt-12 border-t pt-8">
    <div class="flex items-start justify-between gap-6">
      <div>
        <h2 id="protection" class="font-medium">Zugriffsschutz</h2>
        <p class="text-sm text-muted">
          <template v-if="settings.lockedByEnv">Durch MNEMO_KEY dauerhaft aktiv.</template>
          <template v-else-if="settings.enforceApiKeys">Nur mit Schlüssel erreichbar. Ein Schlüssel öffnet alles, auch diese Oberfläche.</template>
          <template v-else>Aus. Wer die Adresse kennt, kann alle Erinnerungen lesen und löschen.</template>
        </p>
      </div>
      <UiSwitch
        :model-value="settings.enforceApiKeys"
        :disabled="busy || settings.lockedByEnv"
        aria-labelledby="protection"
        @update:model-value="setProtection"
      />
    </div>

    <div v-if="secret" class="mt-6" role="status">
      <p class="mb-2 text-sm">Kopiere den neuen Schlüssel jetzt. Er wird nicht noch einmal angezeigt.</p>
      <CopyBlock :text="secret" label="Schlüssel" />
    </div>

    <ul v-if="keys.length" class="mt-6">
      <li v-for="k in keys" :key="k.id" class="flex min-h-14 items-center gap-4 border-b py-2">
        <div class="min-w-0 flex-1">
          <p class="truncate">{{ k.name }}</p>
          <p class="text-[13px] text-muted">
            <span class="font-mono">{{ k.prefix }}</span> ·
            <template v-if="k.space !== 'default'">Gedächtnis „{{ k.space }}“ ·</template>
            {{ k.lastUsedAt ? `genutzt ${formatRelative(k.lastUsedAt)}` : `erstellt ${formatDate(k.createdAt)}` }}
          </p>
        </div>
        <span v-if="k.current" class="text-[13px] text-muted">Dieser Browser</span>
        <ConfirmButton
          v-if="!k.current || !settings.enforceApiKeys"
          label="Löschen"
          confirm="Wirklich löschen?"
          :disabled="busy"
          @confirm="removeKey(k.id)"
        />
      </li>
    </ul>

    <form class="mt-4 flex flex-wrap gap-2" @submit.prevent="createKey">
      <input
        v-model="newName"
        placeholder="Name, z. B. Muse"
        aria-label="Name des neuen Schlüssels"
        maxlength="60"
        required
        class="h-9 min-w-40 flex-1 rounded-lg border bg-transparent px-3 text-sm placeholder:text-muted"
      />
      <input
        v-model="newSpace"
        placeholder="Eigenes Gedächtnis (optional)"
        aria-label="Eigenes Gedächtnis, leer lassen für das gemeinsame"
        maxlength="60"
        class="h-9 min-w-40 flex-1 rounded-lg border bg-transparent px-3 text-sm placeholder:text-muted"
      />
      <UiButton type="submit" :disabled="busy">Schlüssel erstellen</UiButton>
    </form>
  </section>

  <p v-if="error" role="alert" class="mt-4 text-sm text-danger">{{ error }}</p>
</template>
