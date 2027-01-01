import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { DatabaseService } from '../db/database.service';
import { EmbeddingService, fromBlob, similarity, toBlob, VECTOR_MODEL } from './embedding.service';
import { MemoryEngineService } from './memory-engine.service';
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
    const sections: Briefing['sections'] = [{ title: 'Always relevant', memories: fresh(this.engine.pinned(caller.space)) }];

    if (topic) sections.push({ title: `About "${topic}"`, memories: fresh(await this.engine.recall({ query: topic }, caller)) });
    for (const { title, query, limit } of SECTIONS) {
      const candidates = await this.engine.closest(query, caller.space, limit + seen.size);
      sections.push({ title, memories: fresh(candidates.filter((m) => !seen.has(m.id)).slice(0, limit)) });
    }

    const since = Date.now() - HANDOFF_FRESH_DAYS * 86_400_000;
    return {
      handoffs: this.handoffs(caller.space).filter((h) => !h.resumedAt && Date.parse(h.createdAt) > since),
      reminders: topic ? await this.due(topic, caller) : [],
      sections: sections.filter((s) => s.memories.length),
    };
  }

  // Übergaben

  handoffs(space?: string): Handoff[] {
    return this.db
      .prepare('SELECT * FROM handoffs WHERE ?1 IS NULL OR space = ?1 ORDER BY created_at DESC')
      .all(space ?? null)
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
      }));
  }

  /** Eine neue Übergabe mit gleichem Titel löst die alte ab. */
  async handoff(input: HandoffInput, caller: Caller): Promise<Handoff> {
    const title = input.title.trim();
    const vector = await this.embeddings.embedMemory(`${title}. ${input.state}`);
    const id = `ho_${crypto.randomBytes(6).toString('hex')}`;
    this.dbService.transaction(() => {
      const outdated = this.handoffs(caller.space).filter((h) => h.title.toLowerCase() === title.toLowerCase());
      for (const h of outdated) this.db.prepare('DELETE FROM handoffs WHERE id = ?').run(h.id);
      this.db
        .prepare(
          `INSERT INTO handoffs (id, space, title, state, next_step, decisions_json, client, created_at, vector, vector_model)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          caller.space,
          title,
          input.state.trim(),
          input.nextStep.trim(),
          JSON.stringify(input.decisions ?? []),
          caller.client,
          new Date().toISOString(),
          toBlob(vector),
          VECTOR_MODEL,
        );
    });
    return this.handoffs(caller.space).find((h) => h.id === id)!;
  }

  /** Ohne Thema: die neueste offene Übergabe, sonst die neueste überhaupt. */
  async resume(about: string | undefined, caller: Caller): Promise<{ handoff: Handoff; others: Handoff[] } | null> {
    const all = this.handoffs(caller.space);
    let handoff: Handoff | undefined;
    if (about) {
      const wanted = about.trim().toLowerCase();
      handoff = all.find((h) => h.id === wanted || h.title.toLowerCase() === wanted);
      if (!handoff) {
        const [best] = await this.match('handoffs', about, caller.space, HANDOFF_MATCH_MIN);
        handoff = all.find((h) => h.id === best);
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

  reminders(space?: string): Reminder[] {
    return this.db
      .prepare('SELECT * FROM reminders WHERE ?1 IS NULL OR space = ?1 ORDER BY created_at DESC')
      .all(space ?? null)
      .map((r: any) => ({
        id: r.id,
        space: r.space,
        cue: r.cue,
        content: r.content,
        client: r.client,
        createdAt: r.created_at,
      }));
  }

  async remindWhen(cue: string, content: string, caller: Caller): Promise<Reminder> {
    if (!cue.trim() || !content.trim()) throw new BadRequestException('Thema und Inhalt dürfen nicht leer sein.');
    const vector = await this.embeddings.embedMemory(cue.trim());
    const id = `rem_${crypto.randomBytes(6).toString('hex')}`;
    this.db
      .prepare(
        'INSERT INTO reminders (id, space, cue, content, client, created_at, vector, vector_model) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, caller.space, cue.trim(), content.trim(), caller.client, new Date().toISOString(), toBlob(vector), VECTOR_MODEL);
    return this.reminders(caller.space).find((r) => r.id === id)!;
  }

  /** Notizen, deren Thema gerade gefallen ist. Sie bleiben, bis die KI sie mit "forget" erledigt. */
  async due(text: string, caller: Caller): Promise<Reminder[]> {
    const ids = await this.match('reminders', text, caller.space, CUE_MIN);
    const all = this.reminders(caller.space);
    return ids.slice(0, 3).map((id) => all.find((r) => r.id === id)!);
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

  /** Entfernt eine Übergabe oder Notiz. Ohne Angabe eines Gedächtnisses gilt es für alle. */
  remove(id: string, space?: string) {
    const table = id.startsWith('ho_') ? 'handoffs' : 'reminders';
    const info = this.db.prepare(`DELETE FROM ${table} WHERE id = ?1 AND (?2 IS NULL OR space = ?2)`).run(id, space ?? null);
    if (!info.changes) throw new NotFoundException(`${id} nicht gefunden`);
    return { deleted: true, id };
  }
}
