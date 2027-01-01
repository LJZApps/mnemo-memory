<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { KeyRound, Plus, Copy, Check, Trash2, Terminal, Code2 } from 'lucide-vue-next';
import Card from '@/components/ui/Card.vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Badge from '@/components/ui/Badge.vue';
import { api, type ApiKeyItem } from '@/lib/api';
import { formatShortDate } from '@/lib/utils';

const keys = ref<ApiKeyItem[]>([]);
const newKeyName = ref('');
const revealedSecret = ref<string | null>(null);
const copied = ref('');
const snippetTab = ref<'curl' | 'ts' | 'python'>('ts');

const baseUrl = computed(() => window.location.origin);

async function loadKeys() {
  const res = await api.keys();
  keys.value = res.keys;
}

onMounted(loadKeys);

async function createKey() {
  const res = await api.createKey(newKeyName.value || 'Produktions-Agent');
  revealedSecret.value = res.secret;
  newKeyName.value = '';
  await loadKeys();
}

async function removeKey(id: string) {
  await api.deleteKey(id);
  await loadKeys();
}

async function copyText(text: string, tag: string) {
  await navigator.clipboard.writeText(text);
  copied.value = tag;
  setTimeout(() => {
    if (copied.value === tag) copied.value = '';
  }, 1800);
}

const snippets = computed(() => ({
  curl: `curl -X POST ${baseUrl.value}/v1/ingest \\
  -H "Content-Type: application/json" \\
  -d '{"identifier":"maya","content":"Ich wohne jetzt in München","source":"user"}'

curl -X POST ${baseUrl.value}/v1/context \\
  -H "Content-Type: application/json" \\
  -d '{"identifier":"maya","query":"Wohin liefern?"}'`,
  ts: `const BASE = '${baseUrl.value}';

// 1. Fakt einspeisen (lernt, erkennt Widersprüche & Muster)
await fetch(\`\${BASE}/v1/ingest\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    identifier: 'maya',
    content: userMessage,
    source: 'user',
  }),
});

// 2. Prompt-fertigen Kontext abrufen
const { result } = await fetch(\`\${BASE}/v1/context\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ identifier: 'maya', query: userMessage }),
}).then(r => r.json());`,
  python: `import requests

BASE = "${baseUrl.value}"

requests.post(f"{BASE}/v1/ingest", json={
    "identifier": "maya",
    "content": user_message,
    "source": "user",
})

ctx = requests.post(f"{BASE}/v1/context", json={
    "identifier": "maya",
    "query": user_message,
}).json()["result"]`,
}));

const endpoints = [
  { method: 'POST', path: '/v1/ingest', desc: 'Speichert Nachrichten, extrahiert Fakten, ersetzt Widersprüche & verdichtet Muster.' },
  { method: 'POST', path: '/v1/context', desc: 'Liefert einen prompt-fertigen Kontext-Block inkl. Citations und optionaler Verstärkung.' },
  { method: 'POST', path: '/v1/retrieve', desc: 'Semantische + lexikalische Suche mit Relevanz-, Aktualitäts- & Stärke-Score.' },
  { method: 'GET', path: '/v1/memories', desc: 'Listet alle Erinnerungen mit Filtern für identifier, status, source & q.' },
  { method: 'GET', path: '/v1/memories/:id', desc: 'Einzelne Erinnerung inkl. vollständigem Versionsverlauf.' },
  { method: 'DELETE', path: '/v1/memories/:id?restorePrevious=true', desc: 'Löscht eine Erinnerung oder stellt die vorherige Version wieder her.' },
];
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="font-serif text-4xl tracking-tight">API & Schlüssel</h1>
      <p class="text-sm text-muted-foreground">
        Integriere Mnemo über NestJS/Fastify REST-Endpunkte in deine Agenten, Apps oder MCP-Server.
      </p>
    </div>

    <div class="grid gap-5 lg:grid-cols-12">
      <!-- API Keys -->
      <Card class="p-5 lg:col-span-5 space-y-4">
        <div class="flex items-center gap-2">
          <KeyRound class="h-4 w-4 text-olive" />
          <h2 class="text-sm font-semibold tracking-tight">API-Schlüssel</h2>
        </div>

        <div class="flex gap-2">
          <Input v-model="newKeyName" placeholder="Name (z. B. Support-Agent)" @keyup.enter="createKey" />
          <Button variant="accent" @click="createKey">
            <Plus class="h-4 w-4" /> Erstellen
          </Button>
        </div>

        <div
          v-if="revealedSecret"
          class="rounded-xl border border-olive/35 bg-accent/70 p-3 space-y-1.5"
        >
          <p class="text-[11px] font-semibold text-olive">Neuer Schlüssel (jetzt kopieren)</p>
          <div class="flex items-center gap-2">
            <code class="flex-1 truncate font-mono text-xs">{{ revealedSecret }}</code>
            <Button variant="outline" size="sm" @click="copyText(revealedSecret!, 'secret')">
              <Check v-if="copied === 'secret'" class="h-3.5 w-3.5 text-olive" />
              <Copy v-else class="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <div class="divide-y divide-border">
          <div v-for="k in keys" :key="k.id" class="flex items-center justify-between py-3 gap-2">
            <div class="min-w-0">
              <p class="truncate text-sm font-medium">{{ k.name }}</p>
              <p class="font-mono text-[11px] text-muted-foreground">{{ k.prefix }} · {{ formatShortDate(k.createdAt) }}</p>
            </div>
            <Button variant="ghost" size="icon" class="text-muted-foreground hover:text-destructive" @click="removeKey(k.id)">
              <Trash2 class="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </Card>

      <!-- Quickstart code -->
      <Card class="p-5 lg:col-span-7 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <Code2 class="h-4 w-4 text-olive" />
            <h2 class="text-sm font-semibold tracking-tight">Schnellstart</h2>
          </div>
          <div class="flex items-center gap-1 rounded-xl border border-border bg-muted p-0.5">
            <button
              v-for="t in (['ts', 'python', 'curl'] as const)"
              :key="t"
              type="button"
              class="rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer"
              :class="snippetTab === t ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'"
              @click="snippetTab = t"
            >
              {{ t === 'ts' ? 'TypeScript' : t === 'python' ? 'Python' : 'cURL' }}
            </button>
          </div>
        </div>

        <div class="relative">
          <pre class="overflow-x-auto rounded-2xl border border-border bg-[#141714] p-4 font-mono text-xs leading-relaxed text-[#e5e8df]">{{ snippets[snippetTab] }}</pre>
          <Button
            variant="secondary"
            size="sm"
            class="absolute right-3 top-3"
            @click="copyText(snippets[snippetTab], 'code')"
          >
            <Check v-if="copied === 'code'" class="h-3.5 w-3.5 text-olive" />
            <Copy v-else class="h-3.5 w-3.5" />
            {{ copied === 'code' ? 'Kopiert' : 'Kopieren' }}
          </Button>
        </div>
      </Card>
    </div>

    <!-- Endpoint Reference -->
    <Card class="p-5">
      <div class="flex items-center gap-2 mb-4">
        <Terminal class="h-4 w-4 text-olive" />
        <h2 class="text-sm font-semibold tracking-tight">REST-Endpunkte</h2>
      </div>
      <div class="divide-y divide-border">
        <div v-for="ep in endpoints" :key="ep.path" class="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:gap-4">
          <div class="flex items-center gap-2 sm:w-80 shrink-0">
            <Badge :variant="ep.method === 'DELETE' ? 'destructive' : ep.method === 'POST' ? 'olive' : 'muted'" class="font-mono text-[10px]">
              {{ ep.method }}
            </Badge>
            <code class="font-mono text-xs">{{ ep.path }}</code>
          </div>
          <p class="text-xs text-muted-foreground">{{ ep.desc }}</p>
        </div>
      </div>
    </Card>
  </div>
</template>
