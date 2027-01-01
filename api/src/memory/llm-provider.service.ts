import { Injectable } from '@nestjs/common';
import type { ExtractedFact, LlmProviderId, MemoryRecord, ProviderPreset } from './types';

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'local',
    label: 'Lokal (Ohne API-Key)',
    description: 'Schnelle eingebaute Fakten- & Widerspruchs-Extraktion plus lokale N-Gram-Embeddings.',
    defaultBaseUrl: '',
    defaultModel: 'mnemo-heuristic-v1',
    defaultEmbeddingModel: 'local-ngram-128',
    requiresApiKey: false,
    supportsEmbeddings: true,
    models: ['mnemo-heuristic-v1'],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    description: 'GPT-Modelle & optionale text-embedding-3-small Vektoren.',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    defaultEmbeddingModel: 'text-embedding-3-small',
    requiresApiKey: true,
    supportsEmbeddings: true,
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    description: 'Präzise Faktenextraktion und Konflikterkennung mit Claude.',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-haiku-latest',
    defaultEmbeddingModel: 'local-ngram-128',
    requiresApiKey: true,
    supportsEmbeddings: false,
    models: ['claude-3-5-haiku-latest', 'claude-3-7-sonnet-latest', 'claude-sonnet-4-20250514'],
  },
  {
    id: 'google',
    label: 'Google Gemini',
    description: 'Gemini Flash / Pro inkl. nativer Text-Embeddings.',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.0-flash',
    defaultEmbeddingModel: 'text-embedding-004',
    requiresApiKey: true,
    supportsEmbeddings: true,
    models: ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'],
  },
  {
    id: 'ollama',
    label: 'Ollama (Lokal)',
    description: 'Datenschutzfreundliche lokale Modelle über Ollama.',
    defaultBaseUrl: 'http://127.0.0.1:11434',
    defaultModel: 'llama3.2',
    defaultEmbeddingModel: 'nomic-embed-text',
    requiresApiKey: false,
    supportsEmbeddings: true,
    models: ['llama3.2', 'qwen2.5:7b', 'mistral', 'gemma3:4b', 'deepseek-r1:8b'],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    description: 'Ein API-Key für Dutzende Modelle (OpenAI, Claude, Llama, Gemini, Mistral).',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    defaultEmbeddingModel: 'local-ngram-128',
    requiresApiKey: true,
    supportsEmbeddings: false,
    models: [
      'openai/gpt-4o-mini',
      'anthropic/claude-3.5-haiku',
      'google/gemini-2.0-flash-001',
      'meta-llama/llama-3.3-70b-instruct',
      'mistralai/mistral-small-3.1-24b-instruct',
    ],
  },
  {
    id: 'groq',
    label: 'Groq',
    description: 'Ultraschnelle Inferenz für Echtzeit-Memory-Ingest.',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    defaultEmbeddingModel: 'local-ngram-128',
    requiresApiKey: true,
    supportsEmbeddings: false,
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'gemma2-9b-it'],
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    description: 'Europäische Frontier-Modelle via OpenAI-kompatibler API.',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-small-latest',
    defaultEmbeddingModel: 'local-ngram-128',
    requiresApiKey: true,
    supportsEmbeddings: false,
    models: ['mistral-small-latest', 'mistral-medium-latest', 'mistral-large-latest'],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    description: 'Kostengünstige Modelle für große Mengen an Chat-Verläufen.',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    defaultEmbeddingModel: 'local-ngram-128',
    requiresApiKey: true,
    supportsEmbeddings: false,
    models: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    id: 'custom',
    label: 'Custom (OpenAI-kompatibel)',
    description: 'LM Studio, vLLM, LiteLLM, Azure Proxy oder eigener Server.',
    defaultBaseUrl: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    defaultEmbeddingModel: 'local-ngram-128',
    requiresApiKey: false,
    supportsEmbeddings: true,
    models: ['local-model'],
  },
];

const TOPIC_RULES: Array<{ topicKey: string; category: string; regex: RegExp }> = [
  {
    topicKey: 'location',
    category: 'Profil',
    regex: /\b(wohn[et]|lebt?|umgezogen|ziehe?\s+um|adresse|stadt|live[sd]?\s+in|moved?\s+to|address|flat\s+in)\b/i,
  },
  {
    topicKey: 'exam_date',
    category: 'Termine',
    regex: /\b(prüfung|examen|klausur|exam|test\s+am|prüfungstermin)\b/i,
  },
  {
    topicKey: 'grind_preference',
    category: 'Präferenz',
    regex: /\b(mahlgrad|espresso|gemahlen|grind|fine\s+grind|filterkaffee|bohne)\b/i,
  },
  {
    topicKey: 'coffee_order',
    category: 'Bestellung',
    regex: /\b(äthiopisch|ethiopian|tüten|bags|kaffee|coffee|bestell|order)\b/i,
  },
  {
    topicKey: 'diet',
    category: 'Präferenz',
    regex: /\b(vegan|vegetarisch|laktose|allergi|gluten|ernähr|diet|allergic)\b/i,
  },
  {
    topicKey: 'plan_tier',
    category: 'Konto',
    regex: /\b(tarif|plan|team-plan|enterprise|pro-plan|abo|subscription|upgrade|downgrade)\b/i,
  },
  {
    topicKey: 'job_role',
    category: 'Profil',
    regex: /\b(arbeite\s+als|bin\s+jetzt|job|rolle|position|developer|designer|manager|work\s+as)\b/i,
  },
  {
    topicKey: 'name',
    category: 'Profil',
    regex: /\b(heiße|mein\s+name\s+ist|ich\s+bin\s+[A-ZÄÖÜ]|my\s+name\s+is|call\s+me)\b/i,
  },
  {
    topicKey: 'language',
    category: 'Präferenz',
    regex: /\b(sprache|antworte?\s+auf|deutsch|englisch|language|prefer\s+german|prefer\s+english)\b/i,
  },
  {
    topicKey: 'deadline',
    category: 'Termine',
    regex: /\b(deadline|frist|abgabe|board-bericht|board\s+report|präsentation|freitag|montag|datum)\b/i,
  },
];

@Injectable()
export class LlmProviderService {
  getPresets(): ProviderPreset[] {
    return PROVIDER_PRESETS;
  }

  getPreset(id: LlmProviderId): ProviderPreset {
    return PROVIDER_PRESETS.find((p) => p.id === id) ?? PROVIDER_PRESETS[0];
  }

  computeLocalEmbedding(text: string, dims = 128): number[] {
    const vec = new Array<number>(dims).fill(0);
    const normalized = text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!normalized) return vec;

    const tokens = normalized.split(' ').filter((t) => t.length > 1);
    const features: Array<[string, number]> = [];

    for (const tok of tokens) {
      features.push([`w:${tok}`, 2.0]);
      // Simple German/English prefix stem
      if (tok.length > 4) {
        features.push([`p:${tok.slice(0, 4)}`, 1.1]);
      }
      // Character trigrams for fuzzy & compound German word matching
      if (tok.length >= 3) {
        for (let i = 0; i <= tok.length - 3; i++) {
          features.push([`g:${tok.slice(i, i + 3)}`, 0.45]);
        }
      }
    }

    for (let i = 0; i < tokens.length - 1; i++) {
      features.push([`b:${tokens[i]}_${tokens[i + 1]}`, 1.4]);
    }

    for (const [feat, weight] of features) {
      let h = 2166136261;
      for (let i = 0; i < feat.length; i++) {
        h ^= feat.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      const idx = Math.abs(h) % dims;
      const sign = (h & 1) === 0 ? 1 : -1;
      vec[idx] += sign * weight;
    }

    const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
    if (norm > 0) {
      for (let i = 0; i < dims; i++) vec[i] = Number((vec[i] / norm).toFixed(6));
    }
    return vec;
  }

  cosineSimilarity(a: number[], b: number[]): number {
    if (!a || !b || a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
    let dot = 0;
    let na = 0;
    let nb = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    if (na === 0 || nb === 0) return 0;
    return Math.max(0, Math.min(1, dot / (Math.sqrt(na) * Math.sqrt(nb))));
  }

  async embed(
    text: string,
    config: {
      embeddingProvider: 'auto' | 'local' | 'openai' | 'ollama' | 'google';
      provider: LlmProviderId;
      apiKey: string;
      baseUrl: string;
      embeddingModel: string;
    },
  ): Promise<number[]> {
    const mode =
      config.embeddingProvider === 'auto'
        ? config.provider === 'openai' && config.apiKey
          ? 'openai'
          : config.provider === 'google' && config.apiKey
            ? 'google'
            : config.provider === 'ollama'
              ? 'ollama'
              : 'local'
        : config.embeddingProvider;

    try {
      if (mode === 'openai' && config.apiKey) {
        const base = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
        const res = await fetch(`${base}/embeddings`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.embeddingModel || 'text-embedding-3-small',
            input: text.slice(0, 4000),
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const data: any = await res.json();
          const emb = data?.data?.[0]?.embedding;
          if (Array.isArray(emb) && emb.length > 0) return emb;
        }
      } else if (mode === 'ollama') {
        const base = (config.baseUrl || 'http://127.0.0.1:11434').replace(/\/$/, '');
        const res = await fetch(`${base}/api/embeddings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: config.embeddingModel || 'nomic-embed-text',
            prompt: text.slice(0, 4000),
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const data: any = await res.json();
          if (Array.isArray(data?.embedding) && data.embedding.length > 0) return data.embedding;
        }
      } else if (mode === 'google' && config.apiKey) {
        const model = config.embeddingModel || 'text-embedding-004';
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent?key=${encodeURIComponent(config.apiKey)}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: { parts: [{ text: text.slice(0, 4000) }] } }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const data: any = await res.json();
          const emb = data?.embedding?.values;
          if (Array.isArray(emb) && emb.length > 0) return emb;
        }
      }
    } catch {
      // Fallback cleanly to local n-gram embedding
    }

    return this.computeLocalEmbedding(text);
  }

  async extractFacts(
    rawText: string,
    source: 'user' | 'agent',
    existingMemories: MemoryRecord[],
    config: {
      provider: LlmProviderId;
      model: string;
      baseUrl: string;
      apiKey: string;
    },
  ): Promise<{ facts: ExtractedFact[]; usedProvider: LlmProviderId; fallbackNote?: string }> {
    const preset = this.getPreset(config.provider);

    if (config.provider === 'local' || (preset.requiresApiKey && !config.apiKey)) {
      const facts = this.extractFactsHeuristic(rawText, existingMemories);
      return {
        facts,
        usedProvider: 'local',
        fallbackNote:
          config.provider !== 'local' && !config.apiKey
            ? `Kein API-Key für ${preset.label} hinterlegt – lokale Heuristik verwendet.`
            : undefined,
      };
    }

    const existingList = existingMemories
      .slice(0, 20)
      .map((m) => `- [${m.id}] (topic:${m.topicKey ?? 'general'}, ${m.source}) ${m.content}`)
      .join('\n');

    const systemPrompt = `Du bist eine adaptive KI-Gedächtnis-Engine (wie Neurophic).
Extrahiere atomare, prägnante Fakten aus der Nachricht (Quelle: ${source}).
Antworte AUSSCHLIESSLICH mit gültigem JSON im Format:
{"facts":[{"content":"kurzer Fakt in der Sprache der Nachricht","category":"Profil|Präferenz|Termine|Bestellung|Konto|Support|Wissen","topicKey":"kurzer_snake_case_key_oder_null","confidence":0.9,"supersedesId":"id_falls_widerspruch_sonst_null"}]}

Regeln:
- Überschreibe ("supersedesId") NUR, wenn die neue Aussage einen bestehenden Fakt des gleichen Themas direkt ersetzt/aktualisiert (z. B. neuer Wohnort, neues Prüfungsdatum, neuer Tarif).
- Behalte die Sprache der Eingabe bei (Deutsch bleibt Deutsch, Englisch bleibt Englisch).
- Maximal 4 Fakten pro Nachricht.`;

    const userPrompt = `Bestehende aktive Erinnerungen:\n${existingList || '(keine)'}\n\nNeue Nachricht (${source}):\n"${rawText}"`;

    try {
      const jsonText = await this.callChatProvider(systemPrompt, userPrompt, config);
      const parsed = this.parseJsonFacts(jsonText);
      if (parsed.length > 0) {
        return { facts: parsed, usedProvider: config.provider };
      }
    } catch (err: any) {
      return {
        facts: this.extractFactsHeuristic(rawText, existingMemories),
        usedProvider: 'local',
        fallbackNote: `${preset.label} Fehler (${err?.message ?? 'unbekannt'}) – lokale Heuristik als Fallback genutzt.`,
      };
    }

    return {
      facts: this.extractFactsHeuristic(rawText, existingMemories),
      usedProvider: 'local',
      fallbackNote: `${preset.label} lieferte kein gültiges JSON – lokale Heuristik genutzt.`,
    };
  }

  async testConnection(config: {
    provider: LlmProviderId;
    model: string;
    baseUrl: string;
    apiKey: string;
  }): Promise<{ ok: boolean; latencyMs: number; message: string; model: string }> {
    const start = Date.now();
    if (config.provider === 'local') {
      return {
        ok: true,
        latencyMs: Date.now() - start,
        message: 'Lokale Heuristik-Engine & N-Gram-Embeddings sind einsatzbereit.',
        model: 'mnemo-heuristic-v1',
      };
    }

    const preset = this.getPreset(config.provider);
    if (preset.requiresApiKey && !config.apiKey) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message: `Bitte gib zuerst einen API-Key für ${preset.label} ein.`,
        model: config.model || preset.defaultModel,
      };
    }

    try {
      const reply = await this.callChatProvider(
        'Antworte nur mit dem Wort OK.',
        'Ping',
        config,
      );
      return {
        ok: true,
        latencyMs: Date.now() - start,
        message: `Verbunden mit ${preset.label}. Antwort: "${reply.trim().slice(0, 40)}"`,
        model: config.model || preset.defaultModel,
      };
    } catch (err: any) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message: err?.message ?? 'Verbindung fehlgeschlagen.',
        model: config.model || preset.defaultModel,
      };
    }
  }

  private async callChatProvider(
    systemPrompt: string,
    userPrompt: string,
    config: { provider: LlmProviderId; model: string; baseUrl: string; apiKey: string },
  ): Promise<string> {
    const preset = this.getPreset(config.provider);
    const model = config.model || preset.defaultModel;
    const baseUrl = (config.baseUrl || preset.defaultBaseUrl).replace(/\/$/, '');

    if (config.provider === 'anthropic') {
      const res = await fetch(`${baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': config.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 600,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
      const data: any = await res.json();
      return data?.content?.[0]?.text ?? '';
    }

    if (config.provider === 'google') {
      const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.1 },
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
      const data: any = await res.json();
      return data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    }

    if (config.provider === 'ollama') {
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: false,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
      const data: any = await res.json();
      return data?.message?.content ?? '';
    }

    // OpenAI-compatible: openai, openrouter, groq, mistral, deepseek, custom
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
    if (config.provider === 'openrouter') {
      headers['HTTP-Referer'] = 'http://localhost:3100';
      headers['X-Title'] = 'Mnemo Adaptive Memory';
    }

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
    const data: any = await res.json();
    return data?.choices?.[0]?.message?.content ?? '';
  }

  private parseJsonFacts(text: string): ExtractedFact[] {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) return [];
    const obj = JSON.parse(text.slice(start, end + 1));
    if (!Array.isArray(obj?.facts)) return [];
    return obj.facts
      .filter((f: any) => f && typeof f.content === 'string' && f.content.trim().length > 2)
      .slice(0, 4)
      .map((f: any) => ({
        content: f.content.trim(),
        category: typeof f.category === 'string' ? f.category : 'Wissen',
        topicKey: typeof f.topicKey === 'string' && f.topicKey.trim() ? f.topicKey.trim() : null,
        confidence: typeof f.confidence === 'number' ? Math.max(0.2, Math.min(1, f.confidence)) : 0.85,
        supersedesId: typeof f.supersedesId === 'string' && f.supersedesId.trim() ? f.supersedesId.trim() : null,
      }));
  }

  extractFactsHeuristic(rawText: string, existingMemories: MemoryRecord[]): ExtractedFact[] {
    const cleaned = rawText.replace(/\s+/g, ' ').trim();
    if (!cleaned) return [];

    // Split on sentence boundaries while keeping short messages intact
    const parts = cleaned
      .split(/(?<=[.!?])\s+/)
      .map((p) => p.trim())
      .filter((p) => p.length > 3);

    const chunks = parts.length > 0 ? parts.slice(0, 4) : [cleaned];

    return chunks.map((chunk) => {
      const rule = TOPIC_RULES.find((r) => r.regex.test(chunk));
      const topicKey = rule?.topicKey ?? null;
      const category = rule?.category ?? (chunk.includes('?') ? 'Frage' : 'Wissen');
      const isUpdatePhrase =
        /\b(jetzt|inzwischen|nun|neu|umgezogen|gewechselt|verschoben|statt|nicht mehr|now|moved|changed|updated|switched)\b/i.test(
          chunk,
        );

      let supersedesId: string | null = null;
      if (topicKey && isUpdatePhrase) {
        const match = existingMemories.find((m) => m.status === 'current' && m.topicKey === topicKey);
        if (match) supersedesId = match.id;
      } else if (topicKey) {
        // Also detect clear conflicting location / exam date values even without explicit "jetzt"
        const match = existingMemories.find((m) => m.status === 'current' && m.topicKey === topicKey);
        if (match && ['location', 'exam_date', 'plan_tier', 'language', 'job_role'].includes(topicKey)) {
          const oldNorm = match.content.toLowerCase();
          const newNorm = chunk.toLowerCase();
          if (oldNorm !== newNorm) {
            supersedesId = match.id;
          }
        }
      }

      const content = chunk.replace(/[.!?]+$/, '').trim();
      return {
        content: content.charAt(0).toUpperCase() + content.slice(1),
        category,
        topicKey,
        confidence: rule ? 0.91 : 0.78,
        supersedesId,
      };
    });
  }
}
