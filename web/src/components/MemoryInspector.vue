<script setup lang="ts">
import { ref, watch } from 'vue';
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogClose,
} from 'reka-ui';
import { X, Zap, RotateCcw, Trash2, GitBranch, Sparkles, User, Bot, Clock } from 'lucide-vue-next';
import Button from '@/components/ui/Button.vue';
import Badge from '@/components/ui/Badge.vue';
import { api, type MemoryItem } from '@/lib/api';
import { formatShortDate, formatRelativeDate } from '@/lib/utils';

const props = defineProps<{
  memoryId: string | null;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'changed'): void;
  (e: 'select', id: string): void;
}>();

const loading = ref(false);
const busy = ref(false);
const item = ref<MemoryItem | null>(null);
const previous = ref<MemoryItem[]>([]);
const supersededBy = ref<MemoryItem | null>(null);

async function load(id: string) {
  loading.value = true;
  try {
    const res = await api.getMemory(id);
    item.value = res.memory;
    previous.value = res.previous;
    supersededBy.value = res.supersededBy;
  } catch {
    item.value = null;
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.memoryId,
  (id) => {
    if (id) load(id);
    else item.value = null;
  },
  { immediate: true },
);

async function reinforce() {
  if (!item.value) return;
  busy.value = true;
  try {
    await api.reinforce(item.value.id);
    await load(item.value.id);
    emit('changed');
  } finally {
    busy.value = false;
  }
}

async function remove(restorePrevious: boolean) {
  if (!item.value) return;
  busy.value = true;
  try {
    await api.deleteMemory(item.value.id, restorePrevious);
    emit('changed');
    emit('close');
  } finally {
    busy.value = false;
  }
}

const strengthPercent = (v: number) => Math.round(v * 100);
</script>

<template>
  <DialogRoot :open="Boolean(memoryId)" @update:open="(open) => { if (!open) emit('close'); }">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px] transition-opacity" />
      <DialogContent
        class="fixed inset-y-0 right-0 z-50 flex w-full max-w-lg flex-col border-l border-border bg-card shadow-2xl focus:outline-none"
      >
        <div class="flex items-center justify-between border-b border-border px-6 py-4">
          <div class="flex items-center gap-2.5">
            <GitBranch class="h-4 w-4 text-olive" />
            <DialogTitle class="text-sm font-semibold tracking-tight">Erinnerungs-Details</DialogTitle>
          </div>
          <DialogClose
            class="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <X class="h-4 w-4" />
          </DialogClose>
        </div>

        <div v-if="loading" class="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          Lade Verlauf…
        </div>

        <div v-else-if="item" class="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          <div class="space-y-3">
            <div class="flex flex-wrap items-center gap-2">
              <Badge :variant="item.status === 'current' ? 'olive' : item.status === 'superseded' ? 'terracotta' : 'muted'">
                {{ item.status === 'current' ? 'Aktiv' : item.status === 'superseded' ? 'Ersetzt' : 'Verblasst' }}
              </Badge>
              <Badge variant="outline">
                <Sparkles v-if="item.source === 'pattern'" class="h-3 w-3" />
                <Bot v-else-if="item.source === 'agent'" class="h-3 w-3" />
                <User v-else class="h-3 w-3" />
                {{ item.source === 'pattern' ? `Muster (${item.patternCount}×)` : item.source === 'agent' ? 'Agent' : 'Nutzer' }}
              </Badge>
              <Badge variant="muted">{{ item.category }}</Badge>
              <Badge variant="muted" class="font-mono text-[10px]">@{{ item.identifier }}</Badge>
            </div>

            <p class="font-serif text-[26px] leading-snug tracking-tight text-foreground">
              {{ item.content }}
            </p>
            <p class="font-mono text-[11px] text-muted-foreground">ID: {{ item.id }}</p>
          </div>

          <!-- Strength gauge -->
          <div class="rounded-2xl border border-border bg-muted/40 p-4 space-y-3">
            <div class="flex items-center justify-between text-xs">
              <span class="font-medium text-foreground">Aktuelle Erinnerungsstärke</span>
              <span class="font-mono font-semibold text-olive">{{ strengthPercent(item.effectiveStrength) }}%</span>
            </div>
            <div class="h-2 w-full overflow-hidden rounded-full bg-border">
              <div
                class="h-full rounded-full transition-all duration-300"
                :class="item.effectiveStrength < 0.25 ? 'bg-muted-foreground/50' : item.status === 'superseded' ? 'bg-terracotta' : 'bg-olive'"
                :style="{ width: `${strengthPercent(item.effectiveStrength)}%` }"
              />
            </div>
            <div class="grid grid-cols-3 gap-3 pt-1 text-xs">
              <div>
                <p class="text-muted-foreground">Abrufe</p>
                <p class="font-semibold">{{ item.accessCount }}×</p>
              </div>
              <div>
                <p class="text-muted-foreground">Konfidenz</p>
                <p class="font-semibold">{{ Math.round(item.confidence * 100) }}%</p>
              </div>
              <div>
                <p class="text-muted-foreground">Alter</p>
                <p class="font-semibold">{{ Math.round(item.ageDays) }} Tg.</p>
              </div>
            </div>
          </div>

          <!-- Raw quote -->
          <div class="space-y-2">
            <h4 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Ursprüngliche Aussage</h4>
            <blockquote class="rounded-xl border border-border bg-muted/30 px-4 py-3 text-sm italic text-foreground/85">
              „{{ item.rawText }}“
            </blockquote>
            <div class="flex items-center gap-4 text-[11px] text-muted-foreground">
              <span class="inline-flex items-center gap-1">
                <Clock class="h-3 w-3" /> Erstellt: {{ formatShortDate(item.createdAt) }}
              </span>
              <span>Zuletzt abgerufen: {{ formatRelativeDate(item.lastAccessedAt) }}</span>
            </div>
          </div>

          <!-- Lineage -->
          <div v-if="supersededBy || previous.length > 0" class="space-y-3">
            <h4 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Versionsverlauf</h4>
            <div class="space-y-2 border-l-2 border-border pl-4">
              <button
                v-if="supersededBy"
                type="button"
                class="w-full rounded-xl border border-terracotta/30 bg-terracotta/8 p-3 text-left transition hover:bg-terracotta/12 cursor-pointer"
                @click="emit('select', supersededBy.id)"
              >
                <p class="text-[11px] font-semibold text-terracotta">Ersetzt durch (neuer)</p>
                <p class="mt-0.5 text-sm font-medium">{{ supersededBy.content }}</p>
              </button>

              <div class="rounded-xl border border-olive/30 bg-accent/60 p-3">
                <p class="text-[11px] font-semibold text-olive">Aktuelle Ansicht</p>
                <p class="mt-0.5 text-sm font-medium">{{ item.content }}</p>
              </div>

              <button
                v-for="prev in previous"
                :key="prev.id"
                type="button"
                class="w-full rounded-xl border border-border bg-muted/40 p-3 text-left transition hover:bg-muted cursor-pointer"
                @click="emit('select', prev.id)"
              >
                <p class="text-[11px] font-medium text-muted-foreground">Vorherige Version · {{ formatShortDate(prev.createdAt) }}</p>
                <p class="mt-0.5 text-sm text-foreground/80 line-through">{{ prev.content }}</p>
              </button>
            </div>
          </div>
        </div>

        <div v-if="item" class="border-t border-border bg-muted/20 px-6 py-4 flex flex-wrap items-center gap-2">
          <Button variant="accent" size="sm" :disabled="busy || item.status === 'superseded'" @click="reinforce">
            <Zap class="h-3.5 w-3.5" /> Verstärken
          </Button>
          <Button
            v-if="item.replacesId"
            variant="outline"
            size="sm"
            :disabled="busy"
            @click="remove(true)"
          >
            <RotateCcw class="h-3.5 w-3.5" /> Zurücksetzen
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="ml-auto text-destructive hover:bg-destructive/10 hover:text-destructive"
            :disabled="busy"
            @click="remove(false)"
          >
            <Trash2 class="h-3.5 w-3.5" /> Löschen
          </Button>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
