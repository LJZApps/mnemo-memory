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
}

export interface EngineSettings {
  halfLifeDays: number;
  fadeThreshold: number;
  patternThreshold: number;
  enforceApiKeys: boolean;
}

export interface RememberInput {
  identifier: string;
  content: string;
  source: 'user' | 'agent';
  category?: string;
  topic?: string;
  replaces?: string;
}

export interface RecallInput {
  identifier: string;
  query: string;
  limit?: number;
}
