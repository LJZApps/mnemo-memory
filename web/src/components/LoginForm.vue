<script setup lang="ts">
import { ref } from 'vue';
import UiButton from './UiButton.vue';
import { api, needsLogin, session } from '@/lib/api';
import { errorMessage } from '@/lib/utils';

const key = ref('');
const error = ref('');
const busy = ref(false);

async function submit() {
  busy.value = true;
  error.value = '';
  session.set(key.value.trim());
  try {
    await api.settings();
    needsLogin.value = false;
  } catch (err) {
    session.clear();
    error.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="grid min-h-dvh place-items-center px-6">
    <form class="w-full max-w-80" @submit.prevent="submit">
      <h1 class="mb-6 text-xl font-semibold tracking-tight">Mnemo</h1>
      <label for="key" class="mb-1.5 block text-sm">Schlüssel</label>
      <input
        id="key"
        v-model="key"
        type="password"
        autocomplete="current-password"
        required
        autofocus
        class="h-10 w-full rounded-lg border bg-transparent px-3"
      />
      <p v-if="error" role="alert" class="mt-2 text-sm text-danger">{{ error }}</p>
      <UiButton type="submit" variant="solid" class="mt-3 w-full" :disabled="busy">Anmelden</UiButton>
    </form>
  </main>
</template>
