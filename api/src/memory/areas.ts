import type { Caller } from './types';

export const AREAS = ['general', 'projects', 'work', 'family', 'finance', 'health'] as const;
export type Area = (typeof AREAS)[number];

export const AREA_LABELS: Record<Area, string> = {
  general: 'Allgemein',
  projects: 'Projekte',
  work: 'Arbeit',
  family: 'Familie und Freunde',
  finance: 'Finanzen',
  health: 'Gesundheit',
};

/** Für neue Apps vorausgewählt. Familie, Finanzen und Gesundheit gibt es nur auf ausdrücklichen Wunsch. */
export const DEFAULT_AREAS: Area[] = ['general', 'projects', 'work'];

export const isArea = (value: unknown): value is Area => AREAS.includes(value as Area);

/** Unsortiertes sieht nur, wer alles sehen darf, und die App, die es selbst gespeichert hat. */
export function canSee(caller: Caller, entry: { area: Area | null; client: string | null }): boolean {
  if (caller.areas === null) return true;
  if (entry.area === null) return entry.client !== null && entry.client === caller.client;
  return caller.areas.includes(entry.area);
}
