<script setup lang="ts">
import { ref, onMounted } from 'vue';
import {
  LayoutDashboard,
  Brain,
  FlaskConical,
  KeyRound,
  Settings,
  Sun,
  Moon,
  Menu,
  X,
} from 'lucide-vue-next';
import OverviewPage from '@/pages/OverviewPage.vue';
import MemoriesPage from '@/pages/MemoriesPage.vue';
import PlaygroundPage from '@/pages/PlaygroundPage.vue';
import DevelopersPage from '@/pages/DevelopersPage.vue';
import SettingsPage from '@/pages/SettingsPage.vue';
import MemoryInspector from '@/components/MemoryInspector.vue';
import { api, type ActivityEvent, type StatsResponse, type UserSummary } from '@/lib/api';

type TabId = 'overview' | 'memories' | 'playground' | 'developers' | 'settings';

const activeTab = ref<TabId>('overview');
const selectedUserForExplorer = ref<string | undefined>(undefined);
const inspectMemoryId = ref<string | null>(null);
const mobileOpen = ref(false);
const isDark = ref(false);
const refreshTick = ref(0);

const stats = ref<StatsResponse | null>(null);
const users = ref<UserSummary[]>([]);
const events = ref<ActivityEvent[]>([]);

const navItems: Array<{ id: TabId; label: string; icon: any }> = [
  { id: 'overview', label: 'Übersicht', icon: LayoutDashboard },
  { id: 'memories', label: 'Gedächtnis', icon: Brain },
  { id: 'playground', label: 'Playground', icon: FlaskConical },
  { id: 'developers', label: 'API & Keys', icon: KeyRound },
  { id: 'settings', label: 'Provider', icon: Settings },
];

async function refreshAll() {
  try {
    const [s, u, a] = await Promise.all([api.stats(), api.users(), api.activity(20)]);
    stats.value = s;
    users.value = u.users;
    events.value = a.events;
    refreshTick.value += 1;
  } catch (err) {
    console.error('API load error:', err);
  }
}

function navigate(tab: string, identifier?: string) {
  activeTab.value = tab as TabId;
  if (tab === 'memories' && identifier) {
    selectedUserForExplorer.value = identifier;
  }
  mobileOpen.value = false;
}

function toggleTheme() {
  isDark.value = !isDark.value;
  document.documentElement.classList.toggle('dark', isDark.value);
  localStorage.setItem('mnemo_theme', isDark.value ? 'dark' : 'light');
}

async function handleJump(days: number) {
  await api.jumpDays(days);
  await refreshAll();
}

async function handleResetSim() {
  await api.resetSim();
  await refreshAll();
}

onMounted(() => {
  const saved = localStorage.getItem('mnemo_theme');
  if (saved === 'dark') {
    isDark.value = true;
    document.documentElement.classList.add('dark');
  }
  refreshAll();
});
</script>

<template>
  <div class="mnemo-surface min-h-screen flex bg-background text-foreground">
    <!-- Desktop Sidebar -->
    <aside class="hidden lg:flex w-64 shrink-0 flex-col border-r border-border bg-card/70 backdrop-blur-xl sticky top-0 h-screen">
      <div class="flex items-center gap-3 px-6 py-6">
        <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-olive text-white shadow-sm">
          <Brain class="h-5 w-5" />
        </div>
        <div>
          <p class="text-sm font-semibold tracking-tight leading-none">Mnemo</p>
          <p class="text-[11px] text-muted-foreground mt-0.5">Adaptive Memory</p>
        </div>
      </div>

      <nav class="flex-1 px-3 space-y-1">
        <button
          v-for="item in navItems"
          :key="item.id"
          type="button"
          class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition cursor-pointer"
          :class="activeTab === item.id
            ? 'bg-accent text-olive shadow-[inset_0_0_0_1px_rgba(86,102,75,0.16)]'
            : 'text-muted-foreground hover:bg-muted hover:text-foreground'"
          @click="navigate(item.id)"
        >
          <component :is="item.icon" class="h-4 w-4" />
          {{ item.label }}
        </button>
      </nav>

      <div class="p-4 space-y-3 border-t border-border">
        <div class="rounded-xl bg-muted/60 px-3 py-2.5 text-[11px]">
          <div class="flex items-center gap-2 font-medium">
            <span class="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>NestJS + Fastify</span>
          </div>
          <p class="mt-1 text-muted-foreground font-mono truncate">
            LLM: {{ stats?.provider ?? 'local' }}
          </p>
        </div>

        <button
          type="button"
          class="flex w-full items-center justify-between rounded-xl border border-border bg-card px-3 py-2 text-xs font-medium hover:bg-muted transition cursor-pointer"
          @click="toggleTheme"
        >
          <span>{{ isDark ? 'Dunkles Design' : 'Helles Design' }}</span>
          <Sun v-if="isDark" class="h-3.5 w-3.5 text-olive" />
          <Moon v-else class="h-3.5 w-3.5 text-muted-foreground" />
        </button>
      </div>
    </aside>

    <!-- Mobile drawer -->
    <div v-if="mobileOpen" class="fixed inset-0 z-50 lg:hidden flex">
      <div class="fixed inset-0 bg-black/35" @click="mobileOpen = false" />
      <aside class="relative z-10 flex w-64 flex-col bg-card border-r border-border p-4 space-y-4">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <div class="flex h-8 w-8 items-center justify-center rounded-xl bg-olive text-white">
              <Brain class="h-4 w-4" />
            </div>
            <span class="font-semibold text-sm">Mnemo</span>
          </div>
          <button type="button" class="p-1.5 rounded-lg hover:bg-muted" @click="mobileOpen = false">
            <X class="h-4 w-4" />
          </button>
        </div>
        <nav class="space-y-1">
          <button
            v-for="item in navItems"
            :key="item.id"
            type="button"
            class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium"
            :class="activeTab === item.id ? 'bg-accent text-olive' : 'text-muted-foreground'"
            @click="navigate(item.id)"
          >
            <component :is="item.icon" class="h-4 w-4" />
            {{ item.label }}
          </button>
        </nav>
      </aside>
    </div>

    <!-- Main Content -->
    <div class="flex-1 flex flex-col min-w-0">
      <header class="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-border bg-card/85 backdrop-blur-md px-4 py-3">
        <div class="flex items-center gap-2.5">
          <button type="button" class="p-1.5 rounded-lg hover:bg-muted" @click="mobileOpen = true">
            <Menu class="h-5 w-5" />
          </button>
          <span class="font-semibold text-sm">Mnemo</span>
        </div>
        <button type="button" class="p-1.5 rounded-lg hover:bg-muted" @click="toggleTheme">
          <Sun v-if="isDark" class="h-4 w-4" />
          <Moon v-else class="h-4 w-4" />
        </button>
      </header>

      <main class="flex-1 mx-auto w-full max-w-6xl px-5 py-7 sm:px-8 lg:py-9">
        <Transition name="fade-slide" mode="out-in">
          <OverviewPage
            v-if="activeTab === 'overview'"
            key="overview"
            :stats="stats"
            :users="users"
            :events="events"
            @navigate="navigate"
            @jump="handleJump"
            @reset-sim="handleResetSim"
            @inspect="(id) => (inspectMemoryId = id)"
          />
          <MemoriesPage
            v-else-if="activeTab === 'memories'"
            key="memories"
            :users="users"
            :initial-identifier="selectedUserForExplorer"
            :refresh-tick="refreshTick"
            @inspect="(id) => (inspectMemoryId = id)"
            @changed="refreshAll"
          />
          <PlaygroundPage
            v-else-if="activeTab === 'playground'"
            key="playground"
            :users="users"
            @changed="refreshAll"
            @inspect="(id) => (inspectMemoryId = id)"
          />
          <DevelopersPage v-else-if="activeTab === 'developers'" key="developers" />
          <SettingsPage v-else-if="activeTab === 'settings'" key="settings" @changed="refreshAll" />
        </Transition>
      </main>
    </div>

    <MemoryInspector
      :memory-id="inspectMemoryId"
      @close="inspectMemoryId = null"
      @changed="refreshAll"
      @select="(id) => (inspectMemoryId = id)"
    />
  </div>
</template>
