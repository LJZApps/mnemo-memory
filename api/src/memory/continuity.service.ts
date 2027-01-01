import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { DatabaseService } from '../db/database.service';
import { canSee, type Area } from './areas';
import { EmbeddingService, fromBlob, similarity, toBlob, VECTOR_MODEL } from './embedding.service';
import { MemoryEngineService } from './memory-engine.service';
import { rejectSecrets } from './secrets';
import type { Caller, Handoff, HandoffInput, MemoryPublic, Reminder } from './types';

/** Gemessen mit `npm run bench`. Lieber einmal zu viel: Die KI prüft selbst, ob es passt. */
const CUE_MIN = 0.52;
const HANDOFF_MATCH_MIN = 0.45;
/** Danach drängt sich eine Übergabe im Briefing nicht mehr auf, bleibt aber abrufbar. */
const HANDOFF_FRESH_DAYS = 30;

const SECTIONS = [
  { title: 'Who they are', query: 'Who is the user? Name, job, where they live, family', limit: 4 },
  { title: 'How to work with them', query: 'Rules and preferences for how the assistant should answer and behave', limit: 6 },
  { title: 'Current projects and goals', query: 'Projects the user is currently working on, and their goals', limit: 5 },
  { title: 'Dates and open commitments', query: 'Upcoming deadlines, appointments, exams and open tasks', limit: 4 },
];

export interface Briefing {
  handoffs: Handoff[];
  reminders: Reminder[];
  sections: Array<{ title: string; memories: MemoryPublic[] }>;
}

/** Was über ein einzelnes Gespräch hinaus weiterläuft: Briefing, Übergaben und an Themen geknüpfte Notizen. */
@Injectable()
export class ContinuityService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly embeddings: EmbeddingService,
    private readonly engine: MemoryEngineService,
  ) {}

  private get db() {
    return this.dbService.db;
  }

  async briefing(topic: string | undefined, caller: Caller): Promise<Briefing> {
    const seen = new Set<string>();
    const fresh = (memories: MemoryPublic[]) => memories.filter((m) => !seen.has(m.id) && seen.add(m.id));
    const sections: Briefing['sections'] = [{ title: 'Always relevant', memories: fresh(this.engine.pinned(caller)) }];

    if (topic) sections.push({ title: `About "${topic}"`, memories: fresh(await this.engine.recall({ query: topic }, caller)) });
    for (const { title, query, limit } of SECTIONS) {
      const candidates = await this.engine.closest(query, caller, limit + seen.size);
      sections.push({ title, memories: fresh(candidates.filter((m) => !seen.has(m.id)).slice(0, limit)) });
    }

    const since = Date.now() - HANDOFF_FRESH_DAYS * 86_400_000;
    return {
      handoffs: this.handoffs(caller).filter((h) => !h.resumedAt && Date.parse(h.createdAt) > since),
      reminders: topic ? await this.due(topic, caller) : [],
      sections: sections.filter((s) => s.memories.length),
    };
  }

  // Übergaben

  handoffs(caller?: Caller): Handoff[] {
    return this.db
      .prepare('SELECT * FROM handoffs WHERE ?1 IS NULL OR space = ?1 ORDER BY created_at DESC')
      .all(caller?.space ?? null)
      .map((r: any) => ({
        id: r.id,
        space: r.space,
        title: r.title,
        state: r.state,
        nextStep: r.next_step,
        decisions: JSON.parse(r.decisions_json),
        client: r.client,
        createdAt: r.created_at,
        resumedAt: r.resumed_at,
        resumedBy: r.resumed_by,
        area: r.area,
      }))
      .filter((h) => !caller || canSee(caller, h));
  }

  /** Eine neue Übergabe mit gleichem Titel löst die alte ab. */
  async handoff(input: HandoffInput, caller: Caller): Promise<Handoff> {
    rejectSecrets(input.title, input.state, input.nextStep, ...(input.decisions ?? []));
    const title = input.title.trim();
    const vector = await this.embeddings.embedMemory(`${title}. ${input.state}`);
    const id = `ho_${crypto.randomBytes(6).toString('hex')}`;
    this.dbService.transaction(() => {
      const outdated = this.handoffs(caller).filter((h) => h.title.toLowerCase() === title.toLowerCase());
      for (const h of outdated) this.db.prepare('DELETE FROM handoffs WHERE id = ?').run(h.id);
      this.db
        .prepare(
          `INSERT INTO handoffs (id, space, title, state, next_step, decisions_json, client, area, created_at, vector, vector_model)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          caller.space,
          title,
          input.state.trim(),
          input.nextStep.trim(),
          JSON.stringify(input.decisions ?? []),
          caller.client,
          input.area ?? null,
          new Date().toISOString(),
          toBlob(vector),
          VECTOR_MODEL,
        );
    });
    return this.handoffs().find((h) => h.id === id)!;
  }

  /** Ohne Thema: die neueste offene Übergabe, sonst die neueste überhaupt. */
  async resume(about: string | undefined, caller: Caller): Promise<{ handoff: Handoff; others: Handoff[] } | null> {
    const all = this.handoffs(caller);
    let handoff: Handoff | undefined;
    if (about) {
      const wanted = about.trim().toLowerCase();
      handoff = all.find((h) => h.id === wanted || h.title.toLowerCase() === wanted);
      if (!handoff) {
        const ids = await this.match('handoffs', about, caller.space, HANDOFF_MATCH_MIN);
        handoff = ids.flatMap((id) => all.find((h) => h.id === id) ?? [])[0];
      }
    } else {
      handoff = all.find((h) => !h.resumedAt) ?? all[0];
    }
    if (!handoff) return null;
    this.db
      .prepare('UPDATE handoffs SET resumed_at = ?, resumed_by = ? WHERE id = ?')
      .run(new Date().toISOString(), caller.client, handoff.id);
    return { handoff, others: all.filter((h) => h.id !== handoff!.id && !h.resumedAt) };
  }

  // An Themen geknüpfte Notizen

  reminders(caller?: Caller): Reminder[] {
    return this.db
      .prepare('SELECT * FROM reminders WHERE ?1 IS NULL OR space = ?1 ORDER BY created_at DESC')
      .all(caller?.space ?? null)
      .map((r: any) => ({
        id: r.id,
        space: r.space,
        cue: r.cue,
        content: r.content,
        client: r.client,
        createdAt: r.created_at,
        area: r.area,
      }))
      .filter((r) => !caller || canSee(caller, r));
  }

  async remindWhen(cue: string, content: string, caller: Caller, area?: Area): Promise<Reminder> {
    if (!cue.trim() || !content.trim()) throw new BadRequestException('Thema und Inhalt dürfen nicht leer sein.');
    rejectSecrets(cue, content);
    const vector = await this.embeddings.embedMemory(cue.trim());
    const id = `rem_${crypto.randomBytes(6).toString('hex')}`;
    this.db
      .prepare(
        'INSERT INTO reminders (id, space, cue, content, client, area, created_at, vector, vector_model) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, caller.space, cue.trim(), content.trim(), caller.client, area ?? null, new Date().toISOString(), toBlob(vector), VECTOR_MODEL);
    return this.reminders().find((r) => r.id === id)!;
  }

  /** Notizen, deren Thema gerade gefallen ist. Sie bleiben, bis die KI sie mit "forget" erledigt. */
  async due(text: string, caller: Caller): Promise<Reminder[]> {
    const ids = await this.match('reminders', text, caller.space, CUE_MIN);
    const all = this.reminders(caller);
    return ids.flatMap((id) => all.find((r) => r.id === id) ?? []).slice(0, 3);
  }

  private async match(table: 'handoffs' | 'reminders', text: string, space: string, min: number): Promise<string[]> {
    const stale = this.db
      .prepare(
        table === 'handoffs'
          ? "SELECT id, title || '. ' || state AS text FROM handoffs WHERE space = ? AND vector_model IS NOT ?"
          : 'SELECT id, cue AS text FROM reminders WHERE space = ? AND vector_model IS NOT ?',
      )
      .all(space, VECTOR_MODEL) as Array<{ id: string; text: string }>;
    for (const row of stale) {
      this.db
        .prepare(`UPDATE ${table} SET vector = ?, vector_model = ? WHERE id = ?`)
        .run(toBlob(await this.embeddings.embedMemory(row.text)), VECTOR_MODEL, row.id);
    }
    const rows = this.db.prepare(`SELECT id, vector FROM ${table} WHERE space = ?`).all(space) as Array<{
      id: string;
      vector: Uint8Array;
    }>;
    if (!rows.length) return [];
    const query = await this.embeddings.embedQuery(text.slice(0, 1000));
    return rows
      .map((r) => ({ id: r.id, score: similarity(query, fromBlob(r.vector)) }))
      .filter((r) => r.score >= min)
      .sort((a, b) => b.score - a.score)
      .map((r) => r.id);
  }

  /** Entfernt eine Übergabe oder Notiz. Ohne Anrufer (Oberfläche) gilt es für alle. */
  remove(id: string, caller?: Caller) {
    const isHandoff = id.startsWith('ho_');
    const known = isHandoff ? this.handoffs(caller) : this.reminders(caller);
    if (!known.some((entry) => entry.id === id)) throw new NotFoundException(`${id} nicht gefunden`);
    this.db.prepare(`DELETE FROM ${isHandoff ? 'handoffs' : 'reminders'} WHERE id = ?`).run(id);
    return { deleted: true, id };
  }
}
