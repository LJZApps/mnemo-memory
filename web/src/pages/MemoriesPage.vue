<script setup lang="ts">
import { ref, watch } from 'vue';
import { Search, Sparkles, User, Bot, RotateCcw, ChevronRight } from 'lucide-vue-next';
import Card from '@/components/ui/Card.vue';
import Input from '@/components/ui/Input.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import { api, type MemoryItem, type UserSummary } from '@/lib/api';
import { formatRelativeDate } from '@/lib/utils';

const props = defineProps<{
  users: UserSummary[];
  initialIdentifier?: string;
  refreshTick: number;
}>();

const emit = defineEmits<{
  (e: 'inspect', id: string): void;
  (e: 'changed'): void;
}>();

const identifier = ref(props.initialIdentifier || 'all');
const status = ref<'all' | 'current' | 'superseded' | 'faded'>('all');
const source = ref<'all' | 'user' | 'agent' | 'pattern'>('all');
const query = ref('');
const items = ref<MemoryItem[]>([]);
const loading = ref(false);

async function load() {
  loading.value = true;
  try {
    const res = await api.memories({
      identifier: identifier.value,
      status: status.value,
      source: source.value,
      q: query.value,
    });
    items.value = res.memories;
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.initialIdentifier,
  (val) => {
    if (val) identifier.value = val;
  },
);

watch([identifier, status, source, query, () => props.refreshTick], () => load(), { immediate: true });

const statusLabel = (s: MemoryItem['status']) =>
  s === 'current' ? 'Aktiv' : s === 'superseded' ? 'Ersetzt' : 'Verblasst';

const statusOptions = [
  { value: 'all', label: 'Alle Status' },
  { value: 'current', label: 'Aktiv' },
  { value: 'superseded', label: 'Ersetzt' },
  { value: 'faded', label: 'Verblasst' },
] as const;

const sourceOptions = [
  { value: 'all', label: 'Alle Quellen' },
  { value: 'user', label: 'Nutzer' },
  { value: 'agent', label: 'Agent' },
  { value: 'pattern', label: 'Muster' },
] as const;
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 class="font-serif text-4xl tracking-tight">Gedächtnis-Explorer</h1>
        <p class="text-sm text-muted-foreground">
          Untersuche aktive, ersetzte und verblasste Erinnerungen pro Nutzer inklusive Quellenangabe.
        </p>
      </div>
      <Badge variant="outline" class="self-start sm:self-auto font-mono">
        {{ items.length }} Einträge
      </Badge>
    </div>

    <!-- Filter bar -->
    <Card class="p-4 space-y-3">
      <div class="flex flex-col gap-3 md:flex-row md:items-center">
        <div class="relative flex-1">
          <Search class="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input v-model="query" placeholder="Erinnerungen, Zitate oder Kategorien durchsuchen…" class="pl-9" />
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <button
            v-for="opt in statusOptions"
            :key="opt.value"
            type="button"
            class="rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer"
            :class="status === opt.value ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'"
            @click="status = opt.value"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-border">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[11px] font-medium text-muted-foreground mr-1">Nutzer:</span>
          <button
            type="button"
            class="rounded-full px-2.5 py-1 text-[11px] font-medium transition cursor-pointer"
            :class="identifier === 'all' ? 'bg-olive text-white' : 'bg-muted text-muted-foreground hover:text-foreground'"
            @click="identifier = 'all'"
          >
            Alle
          </button>
          <button
            v-for="u in users"
            :key="u.identifier"
            type="button"
            class="rounded-full px-2.5 py-1 text-[11px] font-mono font-medium transition cursor-pointer"
            :class="identifier === u.identifier ? 'bg-olive text-white' : 'bg-muted text-muted-foreground hover:text-foreground'"
            @click="identifier = u.identifier"
          >
            @{{ u.identifier }}
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <button
            v-for="s in sourceOptions"
            :key="s.value"
            type="button"
            class="rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer"
            :class="source === s.value ? 'border-olive bg-accent text-olive' : 'border-border text-muted-foreground hover:text-foreground'"
            @click="source = s.value"
          >
            {{ s.label }}
          </button>
        </div>
      </div>
    </Card>

    <!-- Memory List -->
    <div v-if="loading" class="py-12 text-center text-sm text-muted-foreground">Lade Erinnerungen…</div>

    <div v-else-if="items.length === 0" class="rounded-2xl border border-dashed border-border py-14 text-center">
      <p class="text-sm font-medium text-foreground">Keine Erinnerungen gefunden</p>
      <p class="mt-1 text-xs text-muted-foreground">Passe die Filter an oder füge im Live-Playground neue Fakten hinzu.</p>
      <Button variant="outline" size="sm" class="mt-4" @click="query = ''; status = 'all'; source = 'all'; identifier = 'all'">
        <RotateCcw class="h-3.5 w-3.5" /> Filter zurücksetzen
      </Button>
    </div>

    <div v-else class="grid gap-3">
      <button
        v-for="m in items"
        :key="m.id"
        type="button"
        class="group flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-left transition hover:border-olive/40 card-elevated sm:flex-row sm:items-center sm:justify-between cursor-pointer"
        :class="m.status === 'faded' ? 'opacity-72' : ''"
        @click="emit('inspect', m.id)"
      >
        <div class="min-w-0 flex-1 space-y-1.5">
          <div class="flex flex-wrap items-center gap-1.5">
            <Badge :variant="m.status === 'current' ? 'olive' : m.status === 'superseded' ? 'terracotta' : 'muted'">
              {{ statusLabel(m.status) }}
            </Badge>
            <Badge variant="outline">
              <Sparkles v-if="m.source === 'pattern'" class="h-3 w-3" />
              <Bot v-else-if="m.source === 'agent'" class="h-3 w-3" />
              <User v-else class="h-3 w-3" />
              {{ m.source === 'pattern' ? `Muster ${m.patternCount}×` : m.source === 'agent' ? 'Agent' : 'Nutzer' }}
            </Badge>
            <span class="font-mono text-[11px] text-muted-foreground">@{{ m.identifier }}</span>
            <span class="text-[11px] text-muted-foreground">· {{ m.category }}</span>
          </div>

          <p
            class="text-[15px] font-medium leading-snug"
            :class="m.status === 'superseded' ? 'line-through text-muted-foreground' : 'text-foreground'"
          >
            {{ m.content }}
          </p>
          <p class="truncate text-xs text-muted-foreground">„{{ m.rawText }}“</p>
        </div>

        <div class="flex items-center gap-4 shrink-0">
          <div class="w-24 space-y-1">
            <div class="flex justify-between text-[10px] font-mono">
              <span class="text-muted-foreground">Stärke</span>
              <span :class="m.effectiveStrength < 0.25 ? 'text-muted-foreground' : 'text-olive'">
                {{ Math.round(m.effectiveStrength * 100) }}%
              </span>
            </div>
            <div class="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                class="h-full rounded-full"
                :class="m.status === 'superseded' ? 'bg-terracotta' : m.effectiveStrength < 0.25 ? 'bg-muted-foreground/45' : 'bg-olive'"
                :style="{ width: `${Math.round(m.effectiveStrength * 100)}%` }"
              />
            </div>
          </div>

          <div class="hidden sm:block text-right text-[11px] text-muted-foreground w-20">
            <p>{{ m.accessCount }}× Abruf</p>
            <p>{{ formatRelativeDate(m.updatedAt) }}</p>
          </div>

          <ChevronRight class="h-4 w-4 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-olive" />
        </div>
      </button>
    </div>
  </div>
</template>
