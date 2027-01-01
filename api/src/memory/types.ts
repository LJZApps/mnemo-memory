export type MemorySource = 'user' | 'agent' | 'pattern';
export type MemoryStatus = 'current' | 'superseded' | 'faded';

export type LlmProviderId =
  | 'local'
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'ollama'
  | 'openrouter'
  | 'groq'
  | 'mistral'
  | 'deepseek'
  | 'custom';

export interface ProviderPreset {
  id: LlmProviderId;
  label: string;
  description: string;
  defaultBaseUrl: string;
  defaultModel: string;
  defaultEmbeddingModel: string;
  requiresApiKey: boolean;
  supportsEmbeddings: boolean;
  models: string[];
}

export interface MemoryRecord {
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
  accessCount: number;
  replacesId: string | null;
  supersededById: string | null;
  patternCount: number;
  sourceIds: string[];
  embedding: number[] | null;
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string;
}

export interface MemoryPublic extends Omit<MemoryRecord, 'embedding'> {
  effectiveStrength: number;
  ageDays: number;
}

export interface ScoredMemory extends MemoryPublic {
  relevance: number;
  recency: number;
  strengthScore: number;
  finalScore: number;
}

export interface ActivityEntry {
  id: string;
  identifier: string;
  type: 'ingested' | 'superseded' | 'pattern' | 'reinforced' | 'faded' | 'restored' | 'deleted' | 'recalled' | 'simulated';
  summary: string;
  memoryId: string | null;
  meta: Record<string, unknown>;
  createdAt: string;
}

export interface ApiKeyPublic {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface EngineSettings {
  provider: LlmProviderId;
  model: string;
  baseUrl: string;
  apiKey: string;
  embeddingProvider: 'auto' | 'local' | 'openai' | 'ollama' | 'google';
  embeddingModel: string;
  halfLifeDays: number;
  fadeThreshold: number;
  patternThreshold: number;
  enforceApiKeys: boolean;
  simulatedOffsetDays: number;
}

export interface EngineSettingsPublic extends Omit<EngineSettings, 'apiKey'> {
  hasApiKey: boolean;
  apiKeyPreview: string | null;
}

export interface ExtractedFact {
  content: string;
  category: string;
  topicKey: string | null;
  confidence: number;
  supersedesId?: string | null;
}

export interface IngestDto {
  identifier: string;
  content: string;
  source?: 'user' | 'agent';
  metadata?: Record<string, unknown>;
}

export interface RetrieveDto {
  identifier: string;
  query: string;
  limit?: number;
  includeFaded?: boolean;
  minScore?: number;
}

export interface ContextDto {
  identifier: string;
  query: string;
  limit?: number;
  maxTokens?: number;
  reinforce?: boolean;
}
