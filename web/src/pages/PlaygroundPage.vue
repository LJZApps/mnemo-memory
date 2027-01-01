<script setup lang="ts">
import { ref } from 'vue';
import { Send, Sparkles, User, Bot, Search, GitCompareArrows, CheckCircle2, AlertTriangle } from 'lucide-vue-next';
import Card from '@/components/ui/Card.vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Textarea from '@/components/ui/Textarea.vue';
import Badge from '@/components/ui/Badge.vue';
import Switch from '@/components/ui/Switch.vue';
import { api, type MemoryItem, type ScoredMemory, type UserSummary } from '@/lib/api';

const props = defineProps<{
  users: UserSummary[];
}>();

const emit = defineEmits<{
  (e: 'changed'): void;
  (e: 'inspect', id: string): void;
}>();

const identifier = ref(props.users[0]?.identifier || 'maya');
const ingestText = ref('Ich bin inzwischen nach Hamburg umgezogen, bitte dorthin liefern.');
const ingestSource = ref<'user' | 'agent'>('user');
const ingestBusy = ref(false);
const ingestResult = ref<{
  usedProvider: string;
  fallbackNote: string | null;
  receipt: { ingested: number; superseded: number; patternsDistilled: number };
  memories: MemoryItem[];
  supersededMemories: MemoryItem[];
  distilledPatterns: MemoryItem[];
} | null>(null);
const ingestError = ref('');

const query = ref('Wohin soll der Kaffee geschickt werden und welcher Mahlgrad?');
const reinforceOnRecall = ref(true);
const contextBusy = ref(false);
const contextResult = ref<{
  result: string;
  citations: ScoredMemory[];
  estimatedTokens: number;
} | null>(null);
const contextError = ref('');

const quickPresets = [
  {
    label: 'Umzug (Ersetzt Wohnort)',
    user: 'maya',
    source: 'user' as const,
    text: 'Ich bin jetzt nach Berlin-Mitte umgezogen, bitte künftig dorthin liefern.',
  },
  {
    label: 'Prüfung verschoben',
    user: 'daniel',
    source: 'user' as const,
    text: 'Meine Prüfung wurde jetzt auf den 19. Juni verschoben.',
  },
  {
    label: 'Agent-Annahme',
    user: 'maya',
    source: 'agent' as const,
    text: 'Vielleicht liegt das an der Wasserhärte in deiner Region.',
  },
];

function applyPreset(p: (typeof quickPresets)[number]) {
  identifier.value = p.user;
  ingestSource.value = p.source;
  ingestText.value = p.text;
}

async function runIngest() {
  if (!identifier.value.trim() || !ingestText.value.trim()) return;
  ingestBusy.value = true;
  ingestError.value = '';
  try {
    ingestResult.value = await api.ingest({
      identifier: identifier.value.trim(),
      content: ingestText.value.trim(),
      source: ingestSource.value,
    });
    emit('changed');
  } catch (err: any) {
    ingestError.value = err?.message ?? 'Fehler beim Speichern.';
  } finally {
    ingestBusy.value = false;
  }
}

async function runContext() {
  if (!identifier.value.trim() || !query.value.trim()) return;
  contextBusy.value = true;
  contextError.value = '';
  try {
    contextResult.value = await api.context({
      identifier: identifier.value.trim(),
      query: query.value.trim(),
      limit: 5,
      reinforce: reinforceOnRecall.value,
    });
    emit('changed');
  } catch (err: any) {
    contextError.value = err?.message ?? 'Fehler beim Abrufen.';
  } finally {
    contextBusy.value = false;
  }
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 class="font-serif text-4xl tracking-tight">Live-Playground</h1>
        <p class="text-sm text-muted-foreground">
          Teste <code class="font-mono text-xs">/v1/ingest</code> und <code class="font-mono text-xs">/v1/context</code> direkt mit automatischer Widerspruchs- & Mustererkennung.
        </p>
      </div>

      <div class="flex items-center gap-2">
        <span class="text-xs text-muted-foreground">Aktiver Identifier:</span>
        <Input v-model="identifier" class="w-36 font-mono text-xs" placeholder="z. B. maya" />
      </div>
    </div>

    <!-- Quick test chips -->
    <div class="flex flex-wrap items-center gap-2">
      <span class="text-[11px] font-medium text-muted-foreground">Schnellbeispiele:</span>
      <button
        v-for="p in quickPresets"
        :key="p.label"
        type="button"
        class="rounded-full border border-border bg-card px-3 py-1 text-xs transition hover:border-olive/40 hover:bg-accent cursor-pointer"
        @click="applyPreset(p)"
      >
        {{ p.label }}
      </button>
    </div>

    <div class="grid gap-5 lg:grid-cols-2">
      <!-- INGEST PANEL -->
      <Card class="p-5 flex flex-col gap-4">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-sm font-semibold tracking-tight">1. Nachricht einspeisen (Ingest)</h2>
            <p class="text-xs text-muted-foreground font-mono">POST /v1/ingest</p>
          </div>
          <div class="flex rounded-xl border border-border bg-muted p-0.5">
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer"
              :class="ingestSource === 'user' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'"
              @click="ingestSource = 'user'"
            >
              <User class="h-3 w-3" /> Nutzer
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer"
              :class="ingestSource === 'agent' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'"
              @click="ingestSource = 'agent'"
            >
              <Bot class="h-3 w-3" /> Agent
            </button>
          </div>
        </div>

        <Textarea v-model="ingestText" :rows="4" placeholder="z. B. Ich wohne jetzt in Wien und trinke gerne Hafer-Cappuccino…" />

        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] text-muted-foreground">
            Agent-Aussagen überschreiben niemals Nutzer-Fakten.
          </span>
          <Button variant="accent" :disabled="ingestBusy" @click="runIngest">
            <Send class="h-3.5 w-3.5" /> {{ ingestBusy ? 'Analysiere…' : 'Speichern' }}
          </Button>
        </div>

        <div v-if="ingestError" class="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
          {{ ingestError }}
        </div>

        <div v-if="ingestResult" class="space-y-3 rounded-2xl border border-border bg-muted/35 p-4">
          <div class="flex flex-wrap items-center gap-2">
            <Badge variant="olive">
              <CheckCircle2 class="h-3 w-3" /> {{ ingestResult.receipt.ingested }} gespeichert
            </Badge>
            <Badge v-if="ingestResult.receipt.superseded > 0" variant="terracotta">
              <GitCompareArrows class="h-3 w-3" /> {{ ingestResult.receipt.superseded }} ersetzt
            </Badge>
            <Badge v-if="ingestResult.receipt.patternsDistilled > 0" variant="olive">
              <Sparkles class="h-3 w-3" /> {{ ingestResult.receipt.patternsDistilled }} Muster
            </Badge>
            <span class="ml-auto font-mono text-[10px] text-muted-foreground">
              via {{ ingestResult.usedProvider }}
            </span>
          </div>

          <div
            v-if="ingestResult.fallbackNote"
            class="flex items-start gap-2 rounded-xl border border-terracotta/25 bg-terracotta/8 px-3 py-2 text-[11px] text-terracotta"
          >
            <AlertTriangle class="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>{{ ingestResult.fallbackNote }}</span>
          </div>

          <div class="space-y-2">
            <button
              v-for="m in ingestResult.memories"
              :key="m.id"
              type="button"
              class="flex w-full items-center justify-between rounded-xl border border-border bg-card px-3 py-2.5 text-left text-xs transition hover:border-olive/40 cursor-pointer"
              @click="emit('inspect', m.id)"
            >
              <span class="font-medium">{{ m.content }}</span>
              <Badge variant="muted">{{ m.category }}</Badge>
            </button>

            <div
              v-for="old in ingestResult.supersededMemories"
              :key="old.id"
              class="rounded-xl border border-terracotta/25 bg-terracotta/6 px-3 py-2 text-xs text-muted-foreground line-through"
            >
              Ersetzt: {{ old.content }}
            </div>
          </div>
        </div>
      </Card>

      <!-- CONTEXT PANEL -->
      <Card class="p-5 flex flex-col gap-4">
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-sm font-semibold tracking-tight">2. Prompt-Kontext abrufen</h2>
            <p class="text-xs text-muted-foreground font-mono">POST /v1/context</p>
          </div>
          <label class="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
            <span>Verstärken</span>
            <Switch v-model="reinforceOnRecall" />
          </label>
        </div>

        <Textarea v-model="query" :rows="4" placeholder="Frage deines Nutzers oder Agents…" />

        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] text-muted-foreground">
            Kombiniert Relevanz, Stärke & Aktualität.
          </span>
          <Button :disabled="contextBusy" @click="runContext">
            <Search class="h-3.5 w-3.5" /> {{ contextBusy ? 'Suche…' : 'Kontext bauen' }}
          </Button>
        </div>

        <div v-if="contextError" class="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
          {{ contextError }}
        </div>

        <div v-if="contextResult" class="space-y-3 rounded-2xl border border-border bg-muted/35 p-4">
          <div class="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Prompt-fertiger Block</span>
            <span class="font-mono">~{{ contextResult.estimatedTokens }} Tokens</span>
          </div>

          <pre class="overflow-x-auto whitespace-pre-wrap rounded-xl border border-border bg-card p-3 font-mono text-xs leading-relaxed text-foreground">{{ contextResult.result }}</pre>

          <div v-if="contextResult.citations.length > 0" class="space-y-1.5">
            <p class="text-[11px] font-medium text-muted-foreground">Quellen & Score-Aufschlüsselung</p>
            <button
              v-for="c in contextResult.citations"
              :key="c.id"
              type="button"
              class="flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-left text-xs transition hover:border-olive/40 cursor-pointer"
              @click="emit('inspect', c.id)"
            >
              <span class="truncate font-medium">{{ c.content }}</span>
              <div class="flex items-center gap-2 shrink-0 font-mono text-[10px]">
                <span class="text-muted-foreground">Rel {{ Math.round(c.relevance * 100) }}%</span>
                <span class="text-olive font-semibold">{{ Math.round(c.finalScore * 100) }}%</span>
              </div>
            </button>
          </div>
        </div>
      </Card>
    </div>
  </div>
</template>
