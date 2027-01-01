import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { DatabaseService } from '../db/database.service';
import { cosineSimilarity, embed } from './embedding';
import type {
  ActivityEntry,
  EngineSettings,
  MemoryPublic,
  MemoryRecord,
  RecallInput,
  RememberInput,
  ScoredMemory,
} from './types';

@Injectable()
export class MemoryEngineService {
  constructor(private readonly dbService: DatabaseService) {}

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
      embedding: row.embedding_json ? JSON.parse(row.embedding_json) : null,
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
    const effectiveStrength = Math.max(0.02, Math.min(1, record.strength * decay));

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
    const { embedding, ...rest } = record;
    const { effectiveStrength, ageDays, computedStatus } = this.computeEffectiveStrength(record, settings);
    return {
      ...rest,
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

  remember(input: RememberInput) {
    const { source } = input;
    const identifier = input.identifier.trim();
    const content = input.content.trim();
    if (!identifier || !content) throw new BadRequestException('identifier und content dürfen nicht leer sein.');

    const settings = this.getSettings();
    const category = input.category?.trim() || 'Wissen';
    const topicKey = input.topic?.trim() || null;
    const now = new Date().toISOString();
    const id = `mem_${crypto.randomBytes(6).toString('hex')}`;

    let replaced: MemoryRecord | null = null;
    if (input.replaces) {
      replaced = this.getRecordOrNull(input.replaces);
      if (!replaced || replaced.identifier !== identifier) {
        throw new NotFoundException(`Erinnerung ${input.replaces} nicht gefunden`);
      }
      if (replaced.status === 'superseded') {
        throw new BadRequestException(`${replaced.id} wurde bereits durch ${replaced.supersededById} ersetzt.`);
      }
      // Annahmen eines Agenten überschreiben nie, was der Nutzer selbst gesagt hat.
      if (source === 'agent' && replaced.source === 'user') {
        throw new BadRequestException('Eine Agent-Annahme kann keine Nutzer-Aussage ersetzen.');
      }
    }

    const vector = embed(`${content} ${category} ${topicKey ?? ''}`);
    const similar = this.db
      .prepare("SELECT * FROM memories WHERE identifier = ? AND status != 'superseded'")
      .all(identifier)
      .map((r) => this.rowToRecord(r))
      .filter((m) => m.id !== replaced?.id)
      .map((m) => ({ record: m, score: m.embedding ? cosineSimilarity(vector, m.embedding) : 0 }))
      .filter((m) => m.score >= 0.4 || (topicKey !== null && m.record.topicKey === topicKey))
      .sort((a, b) => b.score - a.score);

    this.insertMemory({ id, identifier, content, source, category, topicKey, vector, now, replacesId: replaced?.id });

    if (replaced) {
      this.db
        .prepare("UPDATE memories SET status = 'superseded', superseded_by_id = ?, updated_at = ? WHERE id = ?")
        .run(id, now, replaced.id);
      this.logActivity(identifier, 'superseded', `Ersetzt: „${replaced.content}“ → „${content}“`, id, {
        previousId: replaced.id,
        source,
      });
    } else {
      this.logActivity(identifier, 'ingested', `Gelernt (${source}): „${content}“`, id, { category, topicKey });
    }

    // Wiederholt sich eine Aussage oft genug, wird daraus ein Muster.
    let pattern: MemoryPublic | null = null;
    const repeats = similar.filter((m) => m.score >= 0.62);
    const observations = repeats.filter((m) => m.record.source !== 'pattern');
    const hasPattern = repeats.length > observations.length;
    if (!replaced && !hasPattern && observations.length + 1 >= settings.patternThreshold) {
      const count = observations.length + 1;
      const patternId = `mem_pat_${crypto.randomBytes(5).toString('hex')}`;
      this.insertMemory({
        id: patternId,
        identifier,
        content,
        source: 'pattern',
        category,
        topicKey,
        vector,
        now,
        patternCount: count,
        sourceIds: [id, ...observations.map((m) => m.record.id)],
      });
      pattern = this.toPublic(this.getRecordOrNull(patternId)!, settings);
      this.logActivity(identifier, 'pattern', `Muster verdichtet (${count}×): ${content}`, patternId);
    }

    return {
      memory: this.toPublic(this.getRecordOrNull(id)!, settings),
      replaced: replaced ? this.toPublic(this.getRecordOrNull(replaced.id)!, settings) : null,
      pattern,
      similar: similar.slice(0, 5).map((m) => this.toPublic(m.record, settings)),
    };
  }

  private insertMemory(m: {
    id: string;
    identifier: string;
    content: string;
    source: MemoryRecord['source'];
    category: string;
    topicKey: string | null;
    vector: number[];
    now: string;
    replacesId?: string;
    patternCount?: number;
    sourceIds?: string[];
  }) {
    this.db
      .prepare(
        `INSERT INTO memories (
          id, identifier, content, raw_text, source, status, category, topic_key,
          confidence, strength, access_count, replaces_id, superseded_by_id,
          pattern_count, source_ids_json, embedding_json, created_at, updated_at, last_accessed_at
        ) VALUES (?, ?, ?, ?, ?, 'current', ?, ?, ?, 1.0, 0, ?, NULL, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        m.id,
        m.identifier,
        m.content,
        m.content,
        m.source,
        m.category,
        m.topicKey,
        m.source === 'agent' ? 0.7 : 0.95,
        m.replacesId ?? null,
        m.patternCount ?? 1,
        JSON.stringify(m.sourceIds ?? []),
        JSON.stringify(m.vector),
        m.now,
        m.now,
        m.now,
      );
  }

  /** Sucht passende Erinnerungen und verstärkt die gefundenen. */
  recall(input: RecallInput): ScoredMemory[] {
    const identifier = input.identifier.trim();
    const query = input.query.trim();
    const limit = Math.max(1, Math.min(25, input.limit ?? 6));
    const settings = this.getSettings();
    const queryVector = embed(query);
    const queryTokens = query
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 2);

    const scored: ScoredMemory[] = [];
    const rows = this.db.prepare("SELECT * FROM memories WHERE identifier = ? AND status != 'superseded'").all(identifier);
    for (const row of rows) {
      const rec = this.rowToRecord(row);
      const pub = this.toPublic(rec, settings);
      if (pub.status === 'faded') continue;

      const semantic = rec.embedding ? cosineSimilarity(queryVector, rec.embedding) : 0;
      const hay = `${rec.content} ${rec.rawText} ${rec.category} ${rec.topicKey ?? ''}`.toLowerCase();
      const hits = queryTokens.filter((t) => hay.includes(t)).length;
      const lexical = queryTokens.length > 0 ? hits / queryTokens.length : 0;

      const relevance = Math.min(1, semantic * 0.65 + lexical * 0.45);
      const recency = Math.pow(0.5, pub.ageDays / Math.max(1, settings.halfLifeDays * 1.6));
      const boost = rec.source === 'pattern' ? 1.12 : 1;
      const score = Math.min(1, (relevance * 0.62 + pub.effectiveStrength * 0.28 + recency * 0.1) * boost);
      scored.push({ ...pub, score: Number(score.toFixed(3)) });
    }

    const results = scored.sort((a, b) => b.score - a.score).slice(0, limit);
    if (results.length > 0) {
      const now = new Date().toISOString();
      const reinforce = this.db.prepare(
        'UPDATE memories SET access_count = access_count + 1, strength = MIN(1.0, strength + 0.08), last_accessed_at = ? WHERE id = ?',
      );
      for (const m of results) reinforce.run(now, m.id);
      this.logActivity(
        identifier,
        'recalled',
        `Abgerufen (${results.length}) für „${query.slice(0, 50)}“`,
        results[0].id,
      );
    }
    return results;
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
