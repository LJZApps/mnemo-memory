<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { Sparkles, CheckCircle2, AlertCircle, FastForward, RotateCcw, Plug, Save, Trash2 } from 'lucide-vue-next';
import Card from '@/components/ui/Card.vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Badge from '@/components/ui/Badge.vue';
import Switch from '@/components/ui/Switch.vue';
import { api, type EngineSettings, type ProviderPreset } from '@/lib/api';

const emit = defineEmits<{
  (e: 'changed'): void;
}>();

const presets = ref<ProviderPreset[]>([]);
const settings = ref<EngineSettings | null>(null);
const apiKeyInput = ref('');
const saving = ref(false);
const savedMsg = ref('');
const testing = ref(false);
const testResult = ref<{ ok: boolean; latencyMs: number; message: string } | null>(null);

const selectedPreset = computed(() =>
  presets.value.find((p) => p.id === settings.value?.provider) ?? presets.value[0],
);

async function load() {
  const [pRes, sRes] = await Promise.all([api.providers(), api.settings()]);
  presets.value = pRes.providers;
  settings.value = sRes;
}

onMounted(load);

function chooseProvider(p: ProviderPreset) {
  if (!settings.value) return;
  settings.value.provider = p.id;
  settings.value.model = p.defaultModel;
  settings.value.baseUrl = p.defaultBaseUrl;
  settings.value.embeddingModel = p.defaultEmbeddingModel;
  testResult.value = null;
}

async function saveSettings() {
  if (!settings.value) return;
  saving.value = true;
  savedMsg.value = '';
  try {
    const payload: any = { ...settings.value };
    if (apiKeyInput.value.trim()) payload.apiKey = apiKeyInput.value.trim();
    const updated = await api.updateSettings(payload);
    settings.value = updated;
    apiKeyInput.value = '';
    savedMsg.value = 'Einstellungen gespeichert';
    emit('changed');
    setTimeout(() => (savedMsg.value = ''), 2500);
  } finally {
    saving.value = false;
  }
}

async function clearSavedKey() {
  if (!settings.value) return;
  settings.value = await api.updateSettings({ clearApiKey: true });
  testResult.value = null;
}

async function runTest() {
  if (!settings.value) return;
  testing.value = true;
  testResult.value = null;
  try {
    testResult.value = await api.testProvider({
      provider: settings.value.provider,
      model: settings.value.model,
      baseUrl: settings.value.baseUrl,
      apiKey: apiKeyInput.value.trim() || undefined,
    });
  } finally {
    testing.value = false;
  }
}

async function jump(days: number) {
  settings.value = await api.jumpDays(days);
  emit('changed');
}

async function resetSim() {
  settings.value = await api.resetSim();
  emit('changed');
}
</script>

<template>
  <div v-if="settings" class="space-y-6">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 class="font-serif text-4xl tracking-tight">LLM-Provider & Engine</h1>
        <p class="text-sm text-muted-foreground">
          Wähle aus 10 LLM-Providern — oder nutze die lokale Engine komplett ohne API-Key.
        </p>
      </div>
      <div class="flex items-center gap-2">
        <span v-if="savedMsg" class="inline-flex items-center gap-1 text-xs font-medium text-olive">
          <CheckCircle2 class="h-3.5 w-3.5" /> {{ savedMsg }}
        </span>
        <Button variant="accent" :disabled="saving" @click="saveSettings">
          <Save class="h-3.5 w-3.5" /> {{ saving ? 'Speichere…' : 'Speichern' }}
        </Button>
      </div>
    </div>

    <!-- Provider grid -->
    <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <button
        v-for="p in presets"
        :key="p.id"
        type="button"
        class="rounded-2xl border p-3.5 text-left transition cursor-pointer"
        :class="settings.provider === p.id
          ? 'border-olive bg-accent/65 shadow-sm'
          : 'border-border bg-card hover:border-olive/35'"
        @click="chooseProvider(p)"
      >
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-semibold tracking-tight">{{ p.label }}</span>
          <span
            v-if="settings.provider === p.id"
            class="h-2 w-2 rounded-full bg-olive"
          />
        </div>
        <p class="mt-1 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
          {{ p.description }}
        </p>
      </button>
    </div>

    <div class="grid gap-5 lg:grid-cols-12">
      <!-- Provider config -->
      <Card class="p-5 lg:col-span-7 space-y-4">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <Sparkles class="h-4 w-4 text-olive" />
            <h2 class="text-sm font-semibold tracking-tight">
              Konfiguration: {{ selectedPreset?.label }}
            </h2>
          </div>
          <Badge v-if="settings.hasApiKey && selectedPreset?.requiresApiKey" variant="olive">
            Key aktiv ({{ settings.apiKeyPreview }})
          </Badge>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-1.5">
            <label class="text-xs font-medium">Modell</label>
            <Input v-model="settings.model" placeholder="Modellname…" />
            <div v-if="selectedPreset && selectedPreset.models.length > 1" class="flex flex-wrap gap-1 pt-1">
              <button
                v-for="m in selectedPreset.models"
                :key="m"
                type="button"
                class="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
                @click="settings.model = m"
              >
                {{ m }}
              </button>
            </div>
          </div>

          <div class="space-y-1.5">
            <label class="text-xs font-medium">Base URL</label>
            <Input
              v-model="settings.baseUrl"
              :disabled="settings.provider === 'local'"
              placeholder="https://api.openai.com/v1"
              class="font-mono text-xs"
            />
          </div>
        </div>

        <div v-if="settings.provider !== 'local'" class="space-y-1.5">
          <label class="text-xs font-medium">API-Key (optional für Ollama/LM Studio)</label>
          <div class="flex gap-2">
            <Input
              v-model="apiKeyInput"
              type="password"
              :placeholder="settings.hasApiKey ? 'Neuen Key eingeben zum Überschreiben…' : 'sk-…'"
              class="font-mono text-xs"
            />
            <Button v-if="settings.hasApiKey" variant="outline" size="icon" title="Key löschen" @click="clearSavedKey">
              <Trash2 class="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <div class="grid gap-4 sm:grid-cols-2 pt-2 border-t border-border">
          <div class="space-y-1.5">
            <label class="text-xs font-medium">Embedding-Strategie</label>
            <select
              v-model="settings.embeddingProvider"
              class="flex h-9 w-full rounded-xl border border-input bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="auto">Automatisch (bester verfügbarer)</option>
              <option value="local">Lokal (N-Gram 128D, immer offline)</option>
              <option value="openai">OpenAI Embeddings</option>
              <option value="google">Google Embeddings</option>
              <option value="ollama">Ollama Embeddings</option>
            </select>
          </div>
          <div class="space-y-1.5">
            <label class="text-xs font-medium">Embedding-Modell</label>
            <Input v-model="settings.embeddingModel" class="font-mono text-xs" />
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-3 pt-2">
          <Button variant="outline" :disabled="testing" @click="runTest">
            <Plug class="h-3.5 w-3.5" /> {{ testing ? 'Teste…' : 'Verbindung testen' }}
          </Button>
          <div
            v-if="testResult"
            class="inline-flex items-center gap-1.5 text-xs"
            :class="testResult.ok ? 'text-olive' : 'text-destructive'"
          >
            <CheckCircle2 v-if="testResult.ok" class="h-3.5 w-3.5 shrink-0" />
            <AlertCircle v-else class="h-3.5 w-3.5 shrink-0" />
            <span>{{ testResult.message }} ({{ testResult.latencyMs }} ms)</span>
          </div>
        </div>
      </Card>

      <!-- Biological decay tuning -->
      <Card class="p-5 lg:col-span-5 space-y-5">
        <h2 class="text-sm font-semibold tracking-tight">Biologischer Verfall & Muster</h2>

        <div class="space-y-2">
          <div class="flex justify-between text-xs">
            <span class="font-medium">Halbwertszeit (ohne Abruf)</span>
            <span class="font-mono font-semibold text-olive">{{ settings.halfLifeDays }} Tage</span>
          </div>
          <input
            v-model.number="settings.halfLifeDays"
            type="range"
            min="7"
            max="180"
            class="w-full accent-[var(--olive)]"
          />
        </div>

        <div class="space-y-2">
          <div class="flex justify-between text-xs">
            <span class="font-medium">Verblass-Schwelle (Out of Search)</span>
            <span class="font-mono font-semibold text-olive">{{ Math.round(settings.fadeThreshold * 100) }}%</span>
          </div>
          <input
            v-model.number="settings.fadeThreshold"
            type="range"
            min="0.1"
            max="0.6"
            step="0.05"
            class="w-full accent-[var(--olive)]"
          />
        </div>

        <div class="space-y-2">
          <div class="flex justify-between text-xs">
            <span class="font-medium">Muster-Verdichtung ab</span>
            <span class="font-mono font-semibold text-olive">{{ settings.patternThreshold }}× Wiederholung</span>
          </div>
          <input
            v-model.number="settings.patternThreshold"
            type="range"
            min="2"
            max="6"
            class="w-full accent-[var(--olive)]"
          />
        </div>

        <div class="flex items-center justify-between pt-2 border-t border-border">
          <div>
            <p class="text-xs font-medium">API-Key-Pflicht aktivieren</p>
            <p class="text-[11px] text-muted-foreground">Für Produktiv-Endpunkte</p>
          </div>
          <Switch v-model="settings.enforceApiKeys" />
        </div>

        <div class="rounded-2xl border border-border bg-muted/40 p-3.5 space-y-2">
          <div class="flex items-center justify-between text-xs">
            <span class="font-medium">Zeitsimulation</span>
            <Badge variant="terracotta">+{{ settings.simulatedOffsetDays }} Tage</Badge>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" @click="jump(14)">
              <FastForward class="h-3 w-3" /> +14 T
            </Button>
            <Button variant="outline" size="sm" @click="jump(30)">
              <FastForward class="h-3 w-3" /> +30 T
            </Button>
            <Button variant="ghost" size="sm" @click="resetSim">
              <RotateCcw class="h-3 w-3" /> Reset
            </Button>
          </div>
        </div>
      </Card>
    </div>
  </div>
</template>
