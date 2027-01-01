import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { DatabaseService } from '../db/database.service';
import { EmbeddingService, fromBlob, similarity, toBlob, VECTOR_MODEL } from './embedding.service';
import type {
  ActivityEntry,
  Caller,
  EngineSettings,
  MemoryPublic,
  MemoryRecord,
  RecallInput,
  RememberInput,
  ScoredMemory,
} from './types';

/*
 * Schwellen für EmbeddingGemma, gemessen mit `npm run bench`.
 * Ein anderes Modell braucht neue Werte.
 */
const RECALL_MIN = 0.54;
const CLOSEST_MIN = 0.42;
const REINFORCE_MIN = 0.58;
const RELATED_MIN = 0.65;
const REPEAT_MIN = 0.8;

const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}._-]{3,}/gu) ?? []);

@Injectable()
export class MemoryEngineService implements OnModuleInit {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly embeddings: EmbeddingService,
  ) {}

  async onModuleInit() {
    await this.fillMissingVectors();
  }

  /** Berechnet Vektoren für Einträge, die aus einer älteren Version stammen. */
  private async fillMissingVectors() {
    const rows = this.db
      .prepare('SELECT id, content FROM memories WHERE vector_model IS NOT ?')
      .all(VECTOR_MODEL) as Array<{ id: string; content: string }>;
    for (const row of rows) this.saveVector(row.id, await this.embeddings.embedMemory(row.content));
  }

  private saveVector(id: string, vector: Float32Array) {
    this.db
      .prepare('UPDATE memories SET vector = ?, vector_model = ? WHERE id = ?')
      .run(toBlob(vector), VECTOR_MODEL, id);
  }

  /** Alle nicht ersetzten Erinnerungen mit ihrer Ähnlichkeit zum Vektor. */
  private compare(space: string, vector: Float32Array) {
    return this.db
      .prepare("SELECT * FROM memories WHERE identifier = ? AND status != 'superseded' AND vector_model = ?")
      .all(space, VECTOR_MODEL)
      .map((row: any) => ({
        record: this.rowToRecord(row),
        score: similarity(vector, fromBlob(row.vector)),
      }));
  }

  private get db() {
    return this.dbService.db;
  }

  private rowToRecord(row: any): MemoryRecord {
    return {
      id: row.id,
      identifier: row.identifier,
      content: row.content,
      rawText: row.raw_text,
      source: row.source,
      status: row.status,
      category: row.category,
      topicKey: row.topic_key,
      confidence: row.confidence,
      strength: row.strength,
      accessCount: row.access_count,
      replacesId: row.replaces_id,
      supersededById: row.superseded_by_id,
      patternCount: row.pattern_count,
      sourceIds: JSON.parse(row.source_ids_json || '[]'),
      client: row.client,
      pinned: Boolean(row.pinned),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastAccessedAt: row.last_accessed_at,
    };
  }

  getSettings(): EngineSettings {
    return this.dbService.readSettings();
  }

  updateSettings(patch: Partial<EngineSettings>): EngineSettings {
    const current = this.getSettings();
    const clamp = (value: unknown, fallback: number, min: number, max: number) => {
      const n = Number(value ?? fallback);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
    };
    const next: EngineSettings = {
      halfLifeDays: clamp(patch?.halfLifeDays, current.halfLifeDays, 1, 365),
      fadeThreshold: clamp(patch?.fadeThreshold, current.fadeThreshold, 0.05, 0.8),
      patternThreshold: clamp(patch?.patternThreshold, current.patternThreshold, 2, 10),
      enforceApiKeys: typeof patch?.enforceApiKeys === 'boolean' ? patch.enforceApiKeys : current.enforceApiKeys,
    };
    this.db.prepare('UPDATE settings SET value_json = ? WHERE key = ?').run(JSON.stringify(next), 'engine');
    return next;
  }

  private computeEffectiveStrength(record: MemoryRecord, settings: EngineSettings): {
    effectiveStrength: number;
    ageDays: number;
    computedStatus: MemoryRecord['status'];
  } {
    const nowMs = Date.now();
    const lastMs = new Date(record.lastAccessedAt).getTime();
    const createdMs = new Date(record.createdAt).getTime();
    const daysSinceAccess = Math.max(0, (nowMs - lastMs) / 86400000);
    const ageDays = Math.max(0, (nowMs - createdMs) / 86400000);

    // Ebbinghaus exponential decay softened by reinforcement count
    const reinforcementFactor = 1 + Math.log1p(record.accessCount) * 0.45;
    const effectiveHalfLife = settings.halfLifeDays * reinforcementFactor;
    const decay = Math.pow(0.5, daysSinceAccess / Math.max(1, effectiveHalfLife));
    const effectiveStrength = record.pinned ? 1 : Math.max(0.02, Math.min(1, record.strength * decay));

    let computedStatus = record.status;
    if (record.status === 'current' && effectiveStrength < settings.fadeThreshold) {
      computedStatus = 'faded';
    } else if (record.status === 'faded' && effectiveStrength >= settings.fadeThreshold) {
      computedStatus = 'current';
    }

    return {
      effectiveStrength: Number(effectiveStrength.toFixed(3)),
      ageDays: Number(ageDays.toFixed(1)),
      computedStatus,
    };
  }

  private toPublic(record: MemoryRecord, settings = this.getSettings()): MemoryPublic {
    const { effectiveStrength, ageDays, computedStatus } = this.computeEffectiveStrength(record, settings);
    return {
      ...record,
      status: record.status === 'superseded' ? 'superseded' : computedStatus,
      effectiveStrength,
      ageDays,
    };
  }

  private logActivity(
    identifier: string,
    type: ActivityEntry['type'],
    summary: string,
    memoryId: string | null = null,
    meta: Record<string, unknown> = {},
  ) {
    this.db
      .prepare(
        `INSERT INTO activity_log (id, identifier, type, summary, memory_id, meta_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(`act_${crypto.randomBytes(6).toString('hex')}`, identifier, type, summary, memoryId, JSON.stringify(meta), new Date().toISOString());
  }

  async remember(input: RememberInput, caller: Caller) {
    const { source } = input;
    const { space } = caller;
    const content = input.content.trim();
    if (!content) throw new BadRequestException('content darf nicht leer sein.');
    const category = input.category?.trim() || 'Wissen';
    const topicKey = input.topic?.trim() || null;
    const vector = await this.embeddings.embedMemory(content);

    return this.dbService.transaction(() => {
      const settings = this.getSettings();
      const now = new Date().toISOString();
      const replaced = input.replaces ? this.replaceable(input.replaces, source, space) : null;
      const related = this.compare(space, vector)
        .filter((m) => m.record.id !== replaced?.id && m.score >= RELATED_MIN)
        .sort((a, b) => b.score - a.score);

      // Wortgleiches wird aufgefrischt statt doppelt gespeichert.
      const known = related.find((m) => m.record.content.toLowerCase() === content.toLowerCase())?.record;
      if (known && !replaced) {
        this.db
          .prepare(
            `UPDATE memories SET strength = 1.0, status = 'current', pattern_count = pattern_count + 1,
             pinned = MAX(pinned, ?), last_accessed_at = ?, updated_at = ? WHERE id = ?`,
          )
          .run(input.always ? 1 : 0, now, now, known.id);
        this.logActivity(space, 'reinforced', `Erneut gehört: „${content}“`, known.id, { client: caller.client });
        return {
          memory: this.toPublic(this.getRecordOrNull(known.id)!, settings),
          alreadyKnown: true,
          replaced: null,
          condense: false,
          similar: [],
        };
      }

      // Wie oft wurde das schon in anderen Worten gesagt?
      const repeats = related.filter((m) => m.score >= REPEAT_MIN).map((m) => m.record);
      const heard = replaced ? 1 : 1 + Math.max(0, ...repeats.map((m) => m.patternCount));

      const id = `mem_${crypto.randomBytes(6).toString('hex')}`;
      this.insertMemory({
        id,
        space,
        content,
        source,
        category,
        topicKey,
        vector,
        now,
        client: caller.client,
        pinned: input.always ?? replaced?.pinned ?? false,
        replacesId: replaced?.id,
        patternCount: heard,
        sourceIds: replaced ? [] : repeats.map((m) => m.id),
      });

      if (replaced) {
        this.db
          .prepare("UPDATE memories SET status = 'superseded', superseded_by_id = ?, updated_at = ? WHERE id = ?")
          .run(id, now, replaced.id);
        this.logActivity(space, 'superseded', `Ersetzt: „${replaced.content}“ → „${content}“`, id, {
          previousId: replaced.id,
          client: caller.client,
        });
      } else {
        this.logActivity(space, 'ingested', `Gelernt: „${content}“`, id, { client: caller.client });
      }

      return {
        memory: this.toPublic(this.getRecordOrNull(id)!, settings),
        alreadyKnown: false,
        replaced: replaced ? this.toPublic(this.getRecordOrNull(replaced.id)!, settings) : null,
        /** Sollte die KI die Wiederholungen zu einer Erinnerung zusammenfassen? */
        condense: heard >= settings.patternThreshold,
        similar: related.slice(0, 3).map((m) => this.toPublic(m.record, settings)),
      };
    });
  }

  private replaceable(id: string, source: RememberInput['source'], space: string): MemoryRecord {
    const target = this.getRecordOrNull(id);
    if (!target || target.identifier !== space) throw new NotFoundException(`Erinnerung ${id} nicht gefunden`);
    if (target.status === 'superseded') {
      throw new BadRequestException(`${id} wurde bereits durch ${target.supersededById} ersetzt.`);
    }
    // Annahmen eines Agenten überschreiben nie, was der Nutzer selbst gesagt hat.
    if (source === 'agent' && target.source === 'user') {
      throw new BadRequestException('Eine Agent-Annahme kann keine Nutzer-Aussage ersetzen.');
    }
    return target;
  }

  private insertMemory(m: {
    id: string;
    space: string;
    content: string;
    source: MemoryRecord['source'];
    category: string;
    topicKey: string | null;
    vector: Float32Array;
    now: string;
    client: string | null;
    pinned: boolean;
    replacesId?: string;
    patternCount?: number;
    sourceIds?: string[];
  }) {
    this.db
      .prepare(
        `INSERT INTO memories (
          id, identifier, content, raw_text, source, status, category, topic_key,
          confidence, strength, access_count, replaces_id, superseded_by_id,
          pattern_count, source_ids_json, client, pinned, created_at, updated_at, last_accessed_at
        ) VALUES (?, ?, ?, ?, ?, 'current', ?, ?, ?, 1.0, 0, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        m.id,
        m.space,
        m.content,
        m.content,
        m.source,
        m.category,
        m.topicKey,
        m.source === 'agent' ? 0.7 : 0.95,
        m.replacesId ?? null,
        m.patternCount ?? 1,
        JSON.stringify(m.sourceIds ?? []),
        m.client,
        m.pinned ? 1 : 0,
        m.now,
        m.now,
        m.now,
      );
    this.saveVector(m.id, m.vector);
  }

  /** Liefert nur, was wirklich passt, und frischt nur sichere Treffer auf. */
  async recall(input: RecallInput, caller: Caller): Promise<ScoredMemory[]> {
    const query = input.query.trim();
    const limit = Math.max(1, Math.min(25, input.limit ?? 6));
    await this.fillMissingVectors();
    const vector = await this.embeddings.embedQuery(query);
    const settings = this.getSettings();
    const queryWords = words(query);

    const results: ScoredMemory[] = [];
    for (const { record, score } of this.compare(caller.space, vector)) {
      const memory = this.toPublic(record, settings);
      if (memory.status === 'faded') continue;
      // Gleiche Wörter zählen zusätzlich, damit auch Namen und Kürzel sicher gefunden werden.
      const memoryWords = words(`${record.content} ${record.topicKey ?? ''}`);
      const shared = [...queryWords].filter((w) => memoryWords.has(w)).length;
      const relevance = score + (queryWords.size ? 0.08 * (shared / queryWords.size) : 0);
      if (relevance < RECALL_MIN) continue;
      // Die Stärke entscheidet nur zwischen ähnlich guten Treffern.
      results.push({ ...memory, relevance, score: relevance + 0.03 * memory.effectiveStrength });
    }
    results.sort((a, b) => b.score - a.score).splice(limit);

    const certain = results.filter((m) => m.relevance >= REINFORCE_MIN);
    if (certain.length) {
      const now = new Date().toISOString();
      this.dbService.transaction(() => {
        const reinforce = this.db.prepare(
          'UPDATE memories SET access_count = access_count + 1, strength = MIN(1.0, strength + 0.08), last_accessed_at = ? WHERE id = ?',
        );
        for (const m of certain) reinforce.run(now, m.id);
        this.logActivity(
          caller.space,
          'recalled',
          `Abgerufen (${results.length}) für „${query.slice(0, 50)}“`,
          certain[0].id,
          { client: caller.client },
        );
      });
    }
    return results;
  }

  pinned(space: string): MemoryPublic[] {
    const settings = this.getSettings();
    return this.db
      .prepare("SELECT * FROM memories WHERE identifier = ? AND pinned = 1 AND status != 'superseded' ORDER BY created_at")
      .all(space)
      .map((row) => this.toPublic(this.rowToRecord(row), settings));
  }

  setPinned(id: string, pinned: boolean) {
    const info = this.db.prepare("UPDATE memories SET pinned = ? WHERE id = ? AND status != 'superseded'").run(pinned ? 1 : 0, id);
    if (!info.changes) throw new NotFoundException(`Erinnerung ${id} nicht gefunden`);
    return { memory: this.toPublic(this.getRecordOrNull(id)!) };
  }

  /** Die ähnlichsten aktiven Erinnerungen, ohne sie aufzufrischen. */
  async closest(query: string, space: string, limit: number): Promise<MemoryPublic[]> {
    await this.fillMissingVectors();
    const settings = this.getSettings();
    return this.compare(space, await this.embeddings.embedQuery(query))
      .map(({ record, score }) => ({ memory: this.toPublic(record, settings), score }))
      .filter((m) => m.memory.status === 'current' && m.score >= CLOSEST_MIN)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((m) => m.memory);
  }

  listMemories(filters: {
    identifier?: string;
    status?: string;
    source?: string;
    q?: string;
  }) {
    const settings = this.getSettings();
    const params: any[] = [];
    const where: string[] = [];

    if (filters.identifier && filters.identifier !== 'all') {
      where.push('identifier = ?');
      params.push(filters.identifier);
    }
    if (filters.source && filters.source !== 'all') {
      where.push('source = ?');
      params.push(filters.source);
    }

    const sql = `SELECT * FROM memories ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY updated_at DESC`;
    const rows = this.db.prepare(sql).all(...params);
    let items = rows.map((r) => this.toPublic(this.rowToRecord(r), settings));

    if (filters.status && filters.status !== 'all') {
      items = items.filter((m) => m.status === filters.status);
    }
    if (filters.q && filters.q.trim()) {
      const q = filters.q.trim().toLowerCase();
      items = items.filter(
        (m) =>
          m.content.toLowerCase().includes(q) ||
          m.rawText.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q) ||
          m.identifier.toLowerCase().includes(q),
      );
    }

    return {
      memories: items,
      total: items.length,
    };
  }

  private getRecordOrNull(id: string): MemoryRecord | null {
    const row = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(id);
    return row ? this.rowToRecord(row) : null;
  }

  getMemoryWithLineage(id: string) {
    const settings = this.getSettings();
    const rec = this.getRecordOrNull(id);
    if (!rec) throw new NotFoundException(`Erinnerung ${id} nicht gefunden`);

    const previous: MemoryPublic[] = [];
    let curPrevId = rec.replacesId;
    const seen = new Set<string>([rec.id]);
    while (curPrevId && !seen.has(curPrevId)) {
      seen.add(curPrevId);
      const p = this.getRecordOrNull(curPrevId);
      if (!p) break;
      previous.push(this.toPublic(p, settings));
      curPrevId = p.replacesId;
    }

    const supersededBy = rec.supersededById ? this.getRecordOrNull(rec.supersededById) : null;

    return {
      memory: this.toPublic(rec, settings),
      previous,
      supersededBy: supersededBy ? this.toPublic(supersededBy, settings) : null,
    };
  }

  reinforceMemory(id: string) {
    const rec = this.getRecordOrNull(id);
    if (!rec) throw new NotFoundException(`Erinnerung ${id} nicht gefunden`);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE memories
         SET strength = 1.0,
             status = CASE WHEN status = 'faded' THEN 'current' ELSE status END,
             access_count = access_count + 1,
             last_accessed_at = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(now, now, id);
    const updated = this.getRecordOrNull(id)!;
    this.logActivity(rec.identifier, 'reinforced', `Verstärkt: „${rec.content}“`, id);
    return { memory: this.toPublic(updated) };
  }

  deleteMemory(id: string, restorePrevious = false, identifier?: string) {
    const rec = this.getRecordOrNull(id);
    if (!rec || (identifier && rec.identifier !== identifier)) throw new NotFoundException(`Erinnerung ${id} nicht gefunden`);

    let restored: MemoryPublic | null = null;
    if (restorePrevious && rec.replacesId) {
      const prev = this.getRecordOrNull(rec.replacesId);
      if (prev) {
        const now = new Date().toISOString();
        this.db
          .prepare('UPDATE memories SET status = ?, superseded_by_id = NULL, updated_at = ? WHERE id = ?')
          .run('current', now, prev.id);
        restored = this.toPublic(this.getRecordOrNull(prev.id)!);
        this.logActivity(
          rec.identifier,
          'restored',
          `Wiederhergestellt: „${prev.content}“ (Ersatz gelöscht)`,
          prev.id,
        );
      }
    }

    this.db.prepare('DELETE FROM memories WHERE id = ?').run(id);
    if (!restored) {
      this.logActivity(rec.identifier, 'deleted', `Gelöscht: „${rec.content}“`, null);
    }

    return {
      deleted: true,
      id,
      restoredPrevious: restored,
    };
  }

  listUsers() {
    const settings = this.getSettings();
    const rows = this.db.prepare('SELECT * FROM memories ORDER BY updated_at DESC').all();
    const map = new Map<
      string,
      {
        identifier: string;
        total: number;
        current: number;
        superseded: number;
        faded: number;
        patterns: number;
        avgStrengthSum: number;
        lastActivity: string;
      }
    >();

    for (const r of rows) {
      const pub = this.toPublic(this.rowToRecord(r), settings);
      let entry = map.get(pub.identifier);
      if (!entry) {
        entry = {
          identifier: pub.identifier,
          total: 0,
          current: 0,
          superseded: 0,
          faded: 0,
          patterns: 0,
          avgStrengthSum: 0,
          lastActivity: pub.updatedAt,
        };
        map.set(pub.identifier, entry);
      }
      entry.total += 1;
      if (pub.status === 'current') entry.current += 1;
      if (pub.status === 'superseded') entry.superseded += 1;
      if (pub.status === 'faded') entry.faded += 1;
      if (pub.source === 'pattern') entry.patterns += 1;
      entry.avgStrengthSum += pub.effectiveStrength;
      if (pub.updatedAt > entry.lastActivity) entry.lastActivity = pub.updatedAt;
    }

    return {
      users: Array.from(map.values()).map((u) => ({
        ...u,
        avgStrength: u.total > 0 ? Number((u.avgStrengthSum / u.total).toFixed(2)) : 0,
      })),
    };
  }

  clearUser(identifier: string) {
    const info = this.db.prepare('DELETE FROM memories WHERE identifier = ?').run(identifier);
    this.logActivity(identifier, 'deleted', `Nutzer-Speicher „${identifier}“ geleert`, null);
    return { cleared: true, identifier, removed: Number(info.changes ?? 0) };
  }

  getActivity(limit = 30): { events: ActivityEntry[] } {
    const rows = this.db
      .prepare('SELECT * FROM activity_log ORDER BY created_at DESC LIMIT ?')
      .all(Math.max(1, Math.min(100, limit)));
    return {
      events: rows.map((r: any) => ({
        id: r.id,
        identifier: r.identifier,
        type: r.type,
        summary: r.summary,
        memoryId: r.memory_id,
        meta: JSON.parse(r.meta_json || '{}'),
        createdAt: r.created_at,
      })),
    };
  }
}
