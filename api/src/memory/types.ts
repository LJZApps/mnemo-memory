export type MemorySource = 'user' | 'agent' | 'pattern';
export type MemoryStatus = 'current' | 'superseded' | 'faded';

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
  /** App, die diese Erinnerung gespeichert hat. */
  client: string | null;
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string;
}

export interface MemoryPublic extends MemoryRecord {
  effectiveStrength: number;
  ageDays: number;
}

export interface ScoredMemory extends MemoryPublic {
  relevance: number;
  score: number;
}

export interface ActivityEntry {
  id: string;
  identifier: string;
  type: 'ingested' | 'superseded' | 'pattern' | 'reinforced' | 'faded' | 'restored' | 'deleted' | 'recalled';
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
  current: boolean;
  space: string;
}

export interface EngineSettings {
  halfLifeDays: number;
  fadeThreshold: number;
  patternThreshold: number;
  enforceApiKeys: boolean;
}

/** Wer ruft an, und mit wessen Gedächtnis? Beides legt der Schlüssel fest, nie die KI. */
export interface Caller {
  space: string;
  client: string | null;
}

export interface RememberInput {
  content: string;
  source: 'user' | 'agent';
  category?: string;
  topic?: string;
  replaces?: string;
}

export interface RecallInput {
  query: string;
  limit?: number;
}
