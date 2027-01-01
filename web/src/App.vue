<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Moon, Sun } from 'lucide-vue-next';
import LoginForm from '@/components/LoginForm.vue';
import ConnectPage from '@/pages/ConnectPage.vue';
import MemoriesPage from '@/pages/MemoriesPage.vue';
import SettingsPage from '@/pages/SettingsPage.vue';
import { needsLogin } from '@/lib/api';

const routes = [
  { hash: '#/', label: 'Erinnerungen', page: MemoriesPage },
  { hash: '#/verbinden', label: 'Verbinden', page: ConnectPage },
  { hash: '#/vergessen', label: 'Vergessen', page: SettingsPage },
];

const hash = ref(location.hash);
const route = computed(() => routes.find((r) => r.hash === hash.value) ?? routes[0]);
const syncHash = () => (hash.value = location.hash);
onMounted(() => window.addEventListener('hashchange', syncHash));
onUnmounted(() => window.removeEventListener('hashchange', syncHash));

const isDark = ref(document.documentElement.classList.contains('dark'));
function toggleTheme() {
  isDark.value = !isDark.value;
  document.documentElement.classList.toggle('dark', isDark.value);
  localStorage.setItem('mnemo_theme', isDark.value ? 'dark' : 'light');
}
</script>

<template>
  <LoginForm v-if="needsLogin" />
  <div v-else class="mx-auto max-w-2xl px-5 pb-24 sm:px-6">
    <header class="flex h-20 items-center gap-4 text-sm sm:h-28 sm:gap-6">
      <nav class="flex flex-1 gap-4 sm:gap-6" aria-label="Hauptnavigation">
        <a
          v-for="r in routes"
          :key="r.hash"
          :href="r.hash"
          class="py-1 transition-colors"
          :class="route === r ? 'font-medium' : 'text-muted hover:text-fg'"
          :aria-current="route === r ? 'page' : undefined"
        >
          {{ r.label }}
        </a>
      </nav>
      <button
        type="button"
        class="-mr-2.5 flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:text-fg"
        :aria-label="isDark ? 'Helles Design' : 'Dunkles Design'"
        @click="toggleTheme"
      >
        <Sun v-if="isDark" class="size-4" />
        <Moon v-else class="size-4" />
      </button>
    </header>
    <main>
      <component :is="route.page" />
    </main>
  </div>
</template>
