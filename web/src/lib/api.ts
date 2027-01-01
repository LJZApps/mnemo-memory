export type MemorySource = 'user' | 'agent' | 'pattern';
export type MemoryStatus = 'current' | 'superseded' | 'faded';

export interface ProviderPreset {
  id: string;
  label: string;
  description: string;
  defaultBaseUrl: string;
  defaultModel: string;
  defaultEmbeddingModel: string;
  requiresApiKey: boolean;
  supportsEmbeddings: boolean;
  models: string[];
}

export interface MemoryItem {
  id: string;
  identifier: string;
  content: string;
  rawText: string;
  source: MemorySource;
  status: MemoryStatus;
  category: string;
  topicKey: string | null;
  confidence: number;
  strength: number;
  effectiveStrength: number;
  ageDays: number;
  accessCount: number;
  replacesId: string | null;
  supersededById: string | null;
  patternCount: number;
  sourceIds: string[];
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string;
}

export interface ScoredMemory extends MemoryItem {
  relevance: number;
  recency: number;
  strengthScore: number;
  finalScore: number;
}

export interface UserSummary {
  identifier: string;
  total: number;
  current: number;
  superseded: number;
  faded: number;
  patterns: number;
  avgStrength: number;
  lastActivity: string;
}

export interface ActivityEvent {
  id: string;
  identifier: string;
  type: 'ingested' | 'superseded' | 'pattern' | 'reinforced' | 'faded' | 'restored' | 'deleted' | 'recalled' | 'simulated';
  summary: string;
  memoryId: string | null;
  meta: Record<string, unknown>;
  createdAt: string;
}

export interface StatsResponse {
  totalMemories: number;
  current: number;
  superseded: number;
  faded: number;
  patterns: number;
  userCount: number;
  totalRecalls: number;
  avgStrength: number;
  simulatedOffsetDays: number;
  provider: string;
  model: string;
  decayCurve: Array<{ day: number; unreinforced: number; reinforced: number }>;
  fadeThreshold: number;
  categories: Array<{ name: string; count: number }>;
}

export interface EngineSettings {
  provider: string;
  model: string;
  baseUrl: string;
  embeddingProvider: 'auto' | 'local' | 'openai' | 'ollama' | 'google';
  embeddingModel: string;
  halfLifeDays: number;
  fadeThreshold: number;
  patternThreshold: number;
  enforceApiKeys: boolean;
  simulatedOffsetDays: number;
  hasApiKey: boolean;
  apiKeyPreview: string | null;
}

export interface ApiKeyItem {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => res.statusText);
    throw new Error(txt || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => req<{ status: string; provider: string; model: string; simulatedOffsetDays: number }>('/v1/health'),
  providers: () => req<{ providers: ProviderPreset[] }>('/v1/providers'),
  stats: () => req<StatsResponse>('/v1/stats'),
  activity: (limit = 25) => req<{ events: ActivityEvent[] }>(`/v1/activity?limit=${limit}`),
  users: () => req<{ users: UserSummary[] }>('/v1/users'),
  clearUser: (identifier: string) =>
    req<{ cleared: boolean; removed: number }>(`/v1/users/${encodeURIComponent(identifier)}`, { method: 'DELETE' }),
  memories: (params: { identifier?: string; status?: string; source?: string; q?: string }) => {
    const sp = new URLSearchParams();
    if (params.identifier) sp.set('identifier', params.identifier);
    if (params.status) sp.set('status', params.status);
    if (params.source) sp.set('source', params.source);
    if (params.q) sp.set('q', params.q);
    return req<{ memories: MemoryItem[]; total: number }>(`/v1/memories?${sp.toString()}`);
  },
  getMemory: (id: string) =>
    req<{ memory: MemoryItem; previous: MemoryItem[]; supersededBy: MemoryItem | null }>(`/v1/memories/${id}`),
  reinforce: (id: string) => req<{ memory: MemoryItem }>(`/v1/memories/${id}/reinforce`, { method: 'POST' }),
  deleteMemory: (id: string, restorePrevious = false) =>
    req<{ deleted: boolean; restoredPrevious: MemoryItem | null }>(
      `/v1/memories/${id}?restorePrevious=${restorePrevious ? 'true' : 'false'}`,
      { method: 'DELETE' },
    ),
  ingest: (payload: { identifier: string; content: string; source: 'user' | 'agent' }) =>
    req<{
      identifier: string;
      source: 'user' | 'agent';
      usedProvider: string;
      fallbackNote: string | null;
      receipt: { ingested: number; superseded: number; patternsDistilled: number };
      memories: MemoryItem[];
      supersededMemories: MemoryItem[];
      distilledPatterns: MemoryItem[];
    }>('/v1/ingest', { method: 'POST', body: JSON.stringify(payload) }),
  context: (payload: { identifier: string; query: string; limit?: number; reinforce?: boolean }) =>
    req<{
      identifier: string;
      query: string;
      result: string;
      citations: ScoredMemory[];
      estimatedTokens: number;
    }>('/v1/context', { method: 'POST', body: JSON.stringify(payload) }),
  settings: () => req<EngineSettings>('/v1/settings'),
  updateSettings: (payload: Partial<EngineSettings> & { apiKey?: string; clearApiKey?: boolean }) =>
    req<EngineSettings>('/v1/settings', { method: 'POST', body: JSON.stringify(payload) }),
  testProvider: (payload: { provider: string; model: string; baseUrl: string; apiKey?: string }) =>
    req<{ ok: boolean; latencyMs: number; message: string; model: string }>('/v1/settings/test-provider', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  jumpDays: (days: number) =>
    req<EngineSettings>('/v1/simulate/jump', { method: 'POST', body: JSON.stringify({ days }) }),
  resetSim: () => req<EngineSettings>('/v1/simulate/reset', { method: 'POST' }),
  keys: () => req<{ keys: ApiKeyItem[] }>('/v1/keys'),
  createKey: (name: string) =>
    req<ApiKeyItem & { secret: string }>('/v1/keys', { method: 'POST', body: JSON.stringify({ name }) }),
  deleteKey: (id: string) => req<{ deleted: boolean }>(`/v1/keys/${id}`, { method: 'DELETE' }),
};
