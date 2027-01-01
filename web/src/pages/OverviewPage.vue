<script setup lang="ts">
import { computed } from 'vue';
import {
  Brain,
  Sparkles,
  GitCompareArrows,
  EyeOff,
  ArrowUpRight,
  FastForward,
  RotateCcw,
  Users,
} from 'lucide-vue-next';
import Card from '@/components/ui/Card.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import type { ActivityEvent, StatsResponse, UserSummary } from '@/lib/api';
import { formatRelativeDate } from '@/lib/utils';

const props = defineProps<{
  stats: StatsResponse | null;
  users: UserSummary[];
  events: ActivityEvent[];
}>();

const emit = defineEmits<{
  (e: 'navigate', tab: string, identifier?: string): void;
  (e: 'jump', days: number): void;
  (e: 'reset-sim'): void;
  (e: 'inspect', memoryId: string): void;
}>();

const chartWidth = 520;
const chartHeight = 175;
const padX = 28;
const padY = 18;

const toX = (day: number) => padX + (day / 180) * (chartWidth - padX * 2);
const toY = (val: number) => chartHeight - padY - val * (chartHeight - padY * 2);

const reinforcedPath = computed(() => {
  const pts = props.stats?.decayCurve ?? [];
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.day).toFixed(1)} ${toY(p.reinforced).toFixed(1)}`).join(' ');
});

const unreinforcedPath = computed(() => {
  const pts = props.stats?.decayCurve ?? [];
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.day).toFixed(1)} ${toY(p.unreinforced).toFixed(1)}`).join(' ');
});

const reinforcedArea = computed(() => {
  const pts = props.stats?.decayCurve ?? [];
  if (!pts.length) return '';
  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.day).toFixed(1)} ${toY(p.reinforced).toFixed(1)}`).join(' ');
  return `${line} L ${toX(180).toFixed(1)} ${toY(0).toFixed(1)} L ${toX(0).toFixed(1)} ${toY(0).toFixed(1)} Z`;
});

const thresholdY = computed(() => toY(props.stats?.fadeThreshold ?? 0.25));

const eventBadge = (type: ActivityEvent['type']) => {
  switch (type) {
    case 'pattern':
      return { variant: 'olive' as const, label: 'Muster' };
    case 'superseded':
      return { variant: 'terracotta' as const, label: 'Ersetzt' };
    case 'faded':
      return { variant: 'muted' as const, label: 'Verblasst' };
    case 'reinforced':
      return { variant: 'olive' as const, label: 'Verstärkt' };
    case 'restored':
      return { variant: 'outline' as const, label: 'Wiederhergestellt' };
    case 'simulated':
      return { variant: 'terracotta' as const, label: 'Zeit' };
    default:
      return { variant: 'default' as const, label: 'Gelernt' };
  }
};
</script>

<template>
  <div class="space-y-6">
    <!-- Hero header -->
    <div class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div class="space-y-1">
        <p class="text-xs font-medium uppercase tracking-widest text-olive">Adaptives Agenten-Gedächtnis</p>
        <h1 class="font-serif text-4xl leading-none tracking-tight sm:text-5xl">
          Wissen, das <span class="italic text-olive">mitlernt</span> und vergisst.
        </h1>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <div
          v-if="stats && stats.simulatedOffsetDays > 0"
          class="inline-flex items-center gap-2 rounded-xl border border-terracotta/30 bg-terracotta/10 px-3 py-1.5 text-xs font-medium text-terracotta"
        >
          <span>Zeitmaschine: +{{ stats.simulatedOffsetDays }} Tage</span>
          <button type="button" class="underline hover:opacity-80 cursor-pointer" @click="emit('reset-sim')">
            <RotateCcw class="h-3.5 w-3.5" />
          </button>
        </div>
        <Button variant="outline" size="sm" @click="emit('jump', 30)">
          <FastForward class="h-3.5 w-3.5" /> +30 Tage simulieren
        </Button>
        <Button variant="accent" size="sm" @click="emit('navigate', 'playground')">
          Live-Playground öffnen <ArrowUpRight class="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>

    <!-- KPI Grid -->
    <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Card class="p-5">
        <div class="flex items-center justify-between">
          <span class="text-xs font-medium text-muted-foreground">Aktive Erinnerungen</span>
          <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-accent text-olive">
            <Brain class="h-4 w-4" />
          </span>
        </div>
        <div class="mt-3 flex items-baseline gap-2">
          <span class="text-3xl font-semibold tracking-tight">{{ stats?.current ?? '—' }}</span>
          <span class="text-xs text-muted-foreground">von {{ stats?.totalMemories ?? 0 }} gesamt</span>
        </div>
        <p class="mt-1.5 text-[11px] text-olive">
          Ø Stärke {{ Math.round((stats?.avgStrength ?? 0) * 100) }}%
        </p>
      </Card>

      <Card class="p-5">
        <div class="flex items-center justify-between">
          <span class="text-xs font-medium text-muted-foreground">Verdichtete Muster</span>
          <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-accent text-olive">
            <Sparkles class="h-4 w-4" />
          </span>
        </div>
        <div class="mt-3 flex items-baseline gap-2">
          <span class="text-3xl font-semibold tracking-tight">{{ stats?.patterns ?? '—' }}</span>
          <span class="text-xs text-muted-foreground">automatisch gelernt</span>
        </div>
        <p class="mt-1.5 text-[11px] text-muted-foreground">
          {{ stats?.totalRecalls ?? 0 }} Abrufe insgesamt
        </p>
      </Card>

      <Card class="p-5">
        <div class="flex items-center justify-between">
          <span class="text-xs font-medium text-muted-foreground">Ersetzt (Historie)</span>
          <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-terracotta/12 text-terracotta">
            <GitCompareArrows class="h-4 w-4" />
          </span>
        </div>
        <div class="mt-3 flex items-baseline gap-2">
          <span class="text-3xl font-semibold tracking-tight">{{ stats?.superseded ?? '—' }}</span>
          <span class="text-xs text-muted-foreground">reversibel archiviert</span>
        </div>
        <p class="mt-1.5 text-[11px] text-muted-foreground">
          Mit 1 Klick wiederherstellbar
        </p>
      </Card>

      <Card class="p-5">
        <div class="flex items-center justify-between">
          <span class="text-xs font-medium text-muted-foreground">Verblasst (Out of Search)</span>
          <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <EyeOff class="h-4 w-4" />
          </span>
        </div>
        <div class="mt-3 flex items-baseline gap-2">
          <span class="text-3xl font-semibold tracking-tight">{{ stats?.faded ?? '—' }}</span>
          <span class="text-xs text-muted-foreground">weiterhin gespeichert</span>
        </div>
        <p class="mt-1.5 text-[11px] text-muted-foreground">
          Schwelle: &lt; {{ Math.round((stats?.fadeThreshold ?? 0.25) * 100) }}% Stärke
        </p>
      </Card>
    </div>

    <!-- Main Bento row -->
    <div class="grid gap-5 lg:grid-cols-12">
      <!-- Ebbinghaus Decay Curve -->
      <Card class="p-5 lg:col-span-7 flex flex-col">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 class="text-sm font-semibold tracking-tight">Vergessens- & Verstärkungskurve</h2>
            <p class="text-xs text-muted-foreground">Ebbinghaus-Verfall über 180 Tage mit und ohne Abruf-Verstärkung</p>
          </div>
          <div class="flex items-center gap-3 text-[11px]">
            <span class="inline-flex items-center gap-1.5 text-olive">
              <span class="h-2 w-2 rounded-full bg-olive" /> Verstärkt
            </span>
            <span class="inline-flex items-center gap-1.5 text-muted-foreground">
              <span class="h-2 w-2 rounded-full bg-terracotta/75" /> Ungenutzt
            </span>
          </div>
        </div>

        <div class="mt-4 w-full overflow-hidden">
          <svg :viewBox="`0 0 ${chartWidth} ${chartHeight}`" class="h-[195px] w-full">
            <defs>
              <linearGradient id="oliveFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="var(--olive)" stop-opacity="0.22" />
                <stop offset="100%" stop-color="var(--olive)" stop-opacity="0.01" />
              </linearGradient>
            </defs>

            <!-- Grid lines -->
            <line
              v-for="pct in [0.25, 0.5, 0.75, 1]"
              :key="pct"
              :x1="padX"
              :x2="chartWidth - padX"
              :y1="toY(pct)"
              :y2="toY(pct)"
              stroke="var(--border)"
              stroke-width="1"
            />

            <!-- Threshold dashed line -->
            <line
              :x1="padX"
              :x2="chartWidth - padX"
              :y1="thresholdY"
              :y2="thresholdY"
              stroke="var(--terracotta)"
              stroke-dasharray="4 4"
              stroke-opacity="0.5"
              stroke-width="1"
            />
            <text
              :x="chartWidth - padX - 4"
              :y="thresholdY - 5"
              text-anchor="end"
              fill="var(--terracotta)"
              font-size="9"
              opacity="0.8"
            >
              Verblass-Schwelle ({{ Math.round((stats?.fadeThreshold ?? 0.25) * 100) }}%)
            </text>

            <path :d="reinforcedArea" fill="url(#oliveFill)" />
            <path :d="unreinforcedPath" fill="none" stroke="var(--terracotta)" stroke-width="2" stroke-opacity="0.75" stroke-linecap="round" />
            <path :d="reinforcedPath" fill="none" stroke="var(--olive)" stroke-width="2.5" stroke-linecap="round" />

            <!-- X labels -->
            <text
              v-for="d in [0, 30, 60, 90, 120, 150, 180]"
              :key="d"
              :x="toX(d)"
              :y="chartHeight - 3"
              text-anchor="middle"
              fill="var(--muted-foreground)"
              font-size="9.5"
            >
              {{ d }}T
            </text>
          </svg>
        </div>
      </Card>

      <!-- Isolated User Stores -->
      <Card class="p-5 lg:col-span-5 flex flex-col">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-sm font-semibold tracking-tight flex items-center gap-2">
              <Users class="h-4 w-4 text-olive" /> Isolierte Nutzer-Speicher
            </h2>
            <p class="text-xs text-muted-foreground">Jeder Identifier besitzt sein eigenes Gedächtnis</p>
          </div>
          <Button variant="ghost" size="sm" @click="emit('navigate', 'memories')">Alle</Button>
        </div>

        <div class="mt-4 space-y-2.5 flex-1">
          <button
            v-for="u in users"
            :key="u.identifier"
            type="button"
            class="group flex w-full items-center justify-between rounded-xl border border-border bg-muted/30 px-3.5 py-3 text-left transition hover:border-olive/35 hover:bg-accent/50 cursor-pointer"
            @click="emit('navigate', 'memories', u.identifier)"
          >
            <div class="flex items-center gap-3">
              <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-olive/12 font-serif text-lg font-semibold text-olive uppercase">
                {{ u.identifier.slice(0, 1) }}
              </div>
              <div>
                <p class="text-sm font-semibold">@{{ u.identifier }}</p>
                <p class="text-[11px] text-muted-foreground">
                  {{ u.current }} aktiv · {{ u.patterns }} Muster · {{ u.superseded }} ersetzt
                </p>
              </div>
            </div>
            <div class="text-right">
              <p class="font-mono text-xs font-semibold text-olive">{{ Math.round(u.avgStrength * 100) }}%</p>
              <p class="text-[10px] text-muted-foreground">Ø Stärke</p>
            </div>
          </button>

          <p v-if="users.length === 0" class="py-8 text-center text-xs text-muted-foreground">
            Noch keine Nutzer-Speicher vorhanden.
          </p>
        </div>
      </Card>
    </div>

    <!-- Activity timeline -->
    <Card class="p-5">
      <div class="flex items-center justify-between mb-4">
        <div>
          <h2 class="text-sm font-semibold tracking-tight">Letzte Gedächtnis-Ereignisse</h2>
          <p class="text-xs text-muted-foreground">Live-Protokoll aus Lernen, Konflikterkennung, Musterbildung und Abruf</p>
        </div>
        <Badge variant="outline" class="font-mono text-[10px]">
          Engine: {{ stats?.provider ?? 'local' }}
        </Badge>
      </div>

      <div class="divide-y divide-border">
        <div
          v-for="ev in events.slice(0, 8)"
          :key="ev.id"
          class="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
        >
          <div class="flex items-center gap-3 min-w-0">
            <Badge :variant="eventBadge(ev.type).variant" class="shrink-0">
              {{ eventBadge(ev.type).label }}
            </Badge>
            <button
              v-if="ev.memoryId"
              type="button"
              class="truncate text-left hover:text-olive transition cursor-pointer"
              @click="emit('inspect', ev.memoryId)"
            >
              {{ ev.summary }}
            </button>
            <span v-else class="truncate text-foreground/85">{{ ev.summary }}</span>
          </div>
          <div class="flex items-center gap-3 shrink-0 text-[11px] text-muted-foreground">
            <span class="font-mono">@{{ ev.identifier }}</span>
            <span>{{ formatRelativeDate(ev.createdAt) }}</span>
          </div>
        </div>
      </div>
    </Card>
  </div>
</template>
