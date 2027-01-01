import { ref } from 'vue';

export type MemorySource = 'user' | 'agent' | 'pattern';
export type MemoryStatus = 'current' | 'superseded' | 'faded';

export type Area = 'general' | 'projects' | 'work' | 'family' | 'finance' | 'health';

export const AREAS: Array<{ id: Area; label: string }> = [
  { id: 'general', label: 'Allgemein' },
  { id: 'projects', label: 'Projekte' },
  { id: 'work', label: 'Arbeit' },
  { id: 'family', label: 'Familie und Freunde' },
  { id: 'finance', label: 'Finanzen' },
  { id: 'health', label: 'Gesundheit' },
];

export const areaLabel = (area: Area | null) => AREAS.find((a) => a.id === area)?.label ?? 'Nicht einsortiert';

export interface ConnectedApp {
  name: string;
  space: string;
  /** Null heißt: alles. */
  areas: Area[] | null;
}

export interface CareChange {
  action: 'sort' | 'merge' | 'retire' | 'insight';
  reason: string;
  before: Array<{ id: string; content: string; area: Area | null }>;
  after: string | null;
  area: Area | null;
  undone: boolean;
}

export interface CareRun {
  id: string;
  client: string | null;
  finishedAt: string;
  changes: CareChange[];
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
  effectiveStrength: number;
  accessCount: number;
  replacesId: string | null;
  patternCount: number;
  client: string | null;
  pinned: boolean;
  area: Area | null;
  validFrom: string;
  validTo: string | null;
  changeReason: string | null;
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string;
}

export interface Handoff {
  id: string;
  space: string;
  title: string;
  state: string;
  nextStep: string;
  decisions: string[];
  client: string | null;
  createdAt: string;
  resumedAt: string | null;
  resumedBy: string | null;
}

export interface Reminder {
  id: string;
  space: string;
  cue: string;
  content: string;
  client: string | null;
  createdAt: string;
}

export interface Settings {
  halfLifeDays: number;
  fadeThreshold: number;
  patternThreshold: number;
  enforceApiKeys: boolean;
  lockedByEnv: boolean;
}

export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  current: boolean;
  space: string;
}

const STORAGE_KEY = 'mnemo_key';

/** True, sobald der Server einen Schlüssel verlangt und keiner (oder ein ungültiger) vorliegt. */
export const needsLogin = ref(false);

export const session = {
  get key() {
    return localStorage.getItem(STORAGE_KEY);
  },
  set(key: string) {
    localStorage.setItem(STORAGE_KEY, key);
  },
  clear() {
    localStorage.removeItem(STORAGE_KEY);
  },
};

async function req<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session.key) headers.Authorization = `Bearer ${session.key}`;

  const res = await fetch(`/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }).catch(
    () => {
      throw new Error('Server nicht erreichbar.');
    },
  );
  if (res.status === 401) needsLogin.value = true;
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.message ?? `Fehler ${res.status}`);
  }
  return res.json();
}

export const api = {
  memories: () => req<{ memories: MemoryItem[] }>('/memories'),
  memory: (id: string) => req<{ previous: MemoryItem[]; supersededBy: MemoryItem | null }>(`/memories/${id}`),
  reinforce: (id: string) => req(`/memories/${id}/reinforce`, 'POST'),
  pin: (id: string, pinned: boolean) => req(`/memories/${id}/pin`, 'POST', { pinned }),
  setArea: (id: string, area: Area) => req(`/memories/${id}/area`, 'POST', { area }),
  reactivate: (id: string) => req(`/memories/${id}/reactivate`, 'POST'),
  careRuns: () => req<{ runs: CareRun[] }>('/care'),
  undoCare: (id: string, index: number) => req(`/care/${id}/undo`, 'POST', { index }),
  apps: () => req<{ apps: ConnectedApp[] }>('/apps'),
  setAppAreas: ({ name, space }: ConnectedApp, areas: Area[]) => req('/apps', 'POST', { name, space, areas }),
  disconnectApp: ({ name, space }: ConnectedApp) => req('/apps/disconnect', 'POST', { name, space }),
  open: () => req<{ handoffs: Handoff[]; reminders: Reminder[] }>('/open'),
  deleteOpen: (id: string) => req(`/open/${id}`, 'DELETE'),
  deleteMemory: (id: string, restorePrevious = false) =>
    req(`/memories/${id}?restorePrevious=${restorePrevious}`, 'DELETE'),
  settings: () => req<Settings>('/settings'),
  updateSettings: (patch: Partial<Settings>) => req<Settings>('/settings', 'POST', patch),
  keys: () => req<{ keys: ApiKey[] }>('/keys'),
  createKey: (name: string, space = '') => req<{ id: string; secret: string }>('/keys', 'POST', { name, space }),
  deleteKey: (id: string) => req(`/keys/${id}`, 'DELETE'),
};
