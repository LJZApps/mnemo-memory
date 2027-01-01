import type { Area } from './areas';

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
  /** Gehört in jedes Briefing und verblasst nie. */
  pinned: boolean;
  /** Null heißt: noch nicht einsortiert. */
  area: Area | null;
  /** Ab wann und bis wann es stimmte. */
  validFrom: string;
  validTo: string | null;
  /** Warum es ersetzt oder abgelegt wurde. */
  changeReason: string | null;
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
  /** Null heißt: alle Bereiche, auch Unsortiertes. */
  areas: Area[] | null;
}

export interface RememberInput {
  content: string;
  source: 'user' | 'agent';
  category?: string;
  topic?: string;
  replaces?: string;
  always?: boolean;
  area?: Area;
  reason?: string;
  since?: string;
}

export interface RecallInput {
  query: string;
  limit?: number;
}

export interface HandoffInput {
  title: string;
  state: string;
  nextStep: string;
  decisions?: string[];
  area?: Area;
}

export interface Handoff {
  id: string;
  space: string;
  title: string;
  state: string;
  nextStep: string;
  decisions: string[];
  area: Area | null;
  client: string | null;
  createdAt: string;
  resumedAt: string | null;
  resumedBy: string | null;
}

/** Taucht auf, sobald das Thema fällt. */
export interface Reminder {
  id: string;
  space: string;
  cue: string;
  area: Area | null;
  content: string;
  client: string | null;
  createdAt: string;
}

export interface CareAction {
  action: 'sort' | 'merge' | 'retire' | 'insight';
  ids: string[];
  content?: string;
  category?: string;
  area?: Area;
  reason: string;
}

export interface CareChange {
  action: CareAction['action'];
  reason: string;
  before: Array<{ id: string; content: string; area: Area | null }>;
  after: string | null;
  area: Area | null;
  newId: string | null;
  undone: boolean;
}

export interface CareRun {
  id: string;
  space: string;
  client: string | null;
  finishedAt: string;
  changes: CareChange[];
}

export interface ConnectedApp {
  name: string;
  space: string;
  areas: Area[] | null;
}
