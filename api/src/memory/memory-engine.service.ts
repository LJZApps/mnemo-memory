import { Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { DatabaseService, DEFAULT_SETTINGS } from '../db/database.service';
import { LlmProviderService } from './llm-provider.service';
import type {
  ActivityEntry,
  ApiKeyPublic,
  ContextDto,
  EngineSettings,
  EngineSettingsPublic,
  IngestDto,
  MemoryPublic,
  MemoryRecord,
  RetrieveDto,
  ScoredMemory,
} from './types';

@Injectable()
export class MemoryEngineService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly llm: LlmProviderService,
  ) {}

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
    const row = this.db.prepare('SELECT value_json FROM settings WHERE key = ?').get('engine') as
      | { value_json: string }
      | undefined;
    if (!row) return { ...DEFAULT_SETTINGS };
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value_json) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  getPublicSettings(): EngineSettingsPublic {
    const s = this.getSettings();
    const { apiKey, ...rest } = s;
    return {
      ...rest,
      hasApiKey: Boolean(apiKey && apiKey.trim().length > 0),
      apiKeyPreview: apiKey ? `${apiKey.slice(0, 6)}••••${apiKey.slice(-4)}` : null,
    };
  }

  updateSettings(patch: Partial<EngineSettings>): EngineSettingsPublic {
    const current = this.getSettings();
    const next: EngineSettings = {
      ...current,
      ...patch,
      // Keep existing key if empty string isn't explicitly clearing it via clearApiKey
      apiKey: patch.apiKey !== undefined ? patch.apiKey : current.apiKey,
      halfLifeDays: Math.max(1, Math.min(365, Number(patch.halfLifeDays ?? current.halfLifeDays))),
      fadeThreshold: Math.max(0.05, Math.min(0.8, Number(patch.fadeThreshold ?? current.fadeThreshold))),
      patternThreshold: Math.max(2, Math.min(10, Number(patch.patternThreshold ?? current.patternThreshold))),
    };
    this.db
      .prepare('INSERT INTO settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json')
      .run('engine', JSON.stringify(next));
    return this.getPublicSettings();
  }

  private computeEffectiveStrength(record: MemoryRecord, settings: EngineSettings): {
    effectiveStrength: number;
    ageDays: number;
    computedStatus: MemoryRecord['status'];
  } {
    const nowMs = Date.now() + (settings.simulatedOffsetDays || 0) * 86400000;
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

  async ingest(dto: IngestDto) {
    const identifier = (dto.identifier || '').trim();
    const content = (dto.content || '').trim();
    const source: 'user' | 'agent' = dto.source === 'agent' ? 'agent' : 'user';
    if (!identifier || !content) {
      throw new Error('identifier und content sind Pflichtfelder.');
    }

    const settings = this.getSettings();
    const existingRows = this.db
      .prepare('SELECT * FROM memories WHERE identifier = ? AND status = ? ORDER BY updated_at DESC')
      .all(identifier, 'current');
    const existing = existingRows.map((r) => this.rowToRecord(r));

    const { facts, usedProvider, fallbackNote } = await this.llm.extractFacts(content, source, existing, {
      provider: settings.provider,
      model: settings.model,
      baseUrl: settings.baseUrl,
      apiKey: settings.apiKey,
    });

    const created: MemoryPublic[] = [];
    const superseded: MemoryPublic[] = [];
    const distilled: MemoryPublic[] = [];
    const now = new Date().toISOString();

    for (const fact of facts) {
      const emb = await this.llm.embed(`${fact.content} ${fact.category} ${fact.topicKey ?? ''}`, {
        embeddingProvider: settings.embeddingProvider,
        provider: settings.provider,
        apiKey: settings.apiKey,
        baseUrl: settings.baseUrl,
        embeddingModel: settings.embeddingModel,
      });

      const id = `mem_${crypto.randomBytes(6).toString('hex')}`;
      let replacesId: string | null = null;

      // Never let agent assumptions overwrite user-stated facts
      if (fact.supersedesId) {
        const target = existing.find((m) => m.id === fact.supersedesId);
        if (target && !(source === 'agent' && target.source === 'user')) {
          replacesId = target.id;
          this.db
            .prepare('UPDATE memories SET status = ?, superseded_by_id = ?, updated_at = ? WHERE id = ?')
            .run('superseded', id, now, target.id);
          const updatedOld = this.getRecordOrNull(target.id);
          if (updatedOld) superseded.push(this.toPublic(updatedOld, settings));
          this.logActivity(
            identifier,
            'superseded',
            `Ersetzt: „${target.content}“ → „${fact.content}“`,
            id,
            { previousId: target.id, source },
          );
        }
      }

      // Check for pattern distillation when similar facts repeat
      const similar = existing.filter((m) => {
        if (m.id === replacesId || !m.embedding || m.embedding.length !== emb.length) return false;
        return this.llm.cosineSimilarity(emb, m.embedding) >= 0.62;
      });

      this.db
        .prepare(
          `INSERT INTO memories (
            id, identifier, content, raw_text, source, status, category, topic_key,
            confidence, strength, access_count, replaces_id, superseded_by_id,
            pattern_count, source_ids_json, embedding_json, created_at, updated_at, last_accessed_at
          ) VALUES (?, ?, ?, ?, ?, 'current', ?, ?, ?, 1.0, 0, ?, NULL, 1, '[]', ?, ?, ?, ?)`,
        )
        .run(
          id,
          identifier,
          fact.content,
          content,
          source,
          fact.category,
          fact.topicKey,
          fact.confidence,
          replacesId,
          JSON.stringify(emb),
          now,
          now,
          now,
        );

      const newRec = this.getRecordOrNull(id)!;
      created.push(this.toPublic(newRec, settings));

      if (!replacesId) {
        this.logActivity(identifier, 'ingested', `Gelernt (${source}): „${fact.content}“`, id, {
          category: fact.category,
          topicKey: fact.topicKey,
        });
      }

      // Automatically distill a pattern memory if repetition reaches threshold
      if (!replacesId && similar.length + 1 >= settings.patternThreshold) {
        const existingPattern = existing.find(
          (m) => m.source === 'pattern' && m.topicKey && m.topicKey === fact.topicKey,
        );
        if (!existingPattern) {
          const pid = `mem_pat_${crypto.randomBytes(5).toString('hex')}`;
          const patternText = `Muster: ${fact.content} (${similar.length + 1}× beobachtet)`;
          const pEmb = await this.llm.embed(patternText, {
            embeddingProvider: settings.embeddingProvider,
            provider: settings.provider,
            apiKey: settings.apiKey,
            baseUrl: settings.baseUrl,
            embeddingModel: settings.embeddingModel,
          });
          this.db
            .prepare(
              `INSERT INTO memories (
                id, identifier, content, raw_text, source, status, category, topic_key,
                confidence, strength, access_count, replaces_id, superseded_by_id,
                pattern_count, source_ids_json, embedding_json, created_at, updated_at, last_accessed_at
              ) VALUES (?, ?, ?, ?, 'pattern', 'current', ?, ?, 0.95, 1.0, 1, NULL, NULL, ?, ?, ?, ?, ?, ?)`,
            )
            .run(
              pid,
              identifier,
              patternText,
              content,
              fact.category,
              fact.topicKey,
              similar.length + 1,
              JSON.stringify([id, ...similar.map((s) => s.id)]),
              JSON.stringify(pEmb),
              now,
              now,
              now,
            );
          const patRec = this.getRecordOrNull(pid)!;
          distilled.push(this.toPublic(patRec, settings));
          this.logActivity(identifier, 'pattern', `Muster verdichtet (${similar.length + 1}×): ${fact.content}`, pid);
        }
      }
    }

    return {
      identifier,
      source,
      usedProvider,
      fallbackNote: fallbackNote ?? null,
      receipt: {
        ingested: created.length,
        superseded: superseded.length,
        patternsDistilled: distilled.length,
      },
      memories: created,
      supersededMemories: superseded,
      distilledPatterns: distilled,
    };
  }

  async retrieve(dto: RetrieveDto): Promise<{ query: string; identifier: string; results: ScoredMemory[] }> {
    const identifier = (dto.identifier || '').trim();
    const query = (dto.query || '').trim();
    const limit = Math.max(1, Math.min(25, dto.limit ?? 6));
    const includeFaded = Boolean(dto.includeFaded);
    const minScore = dto.minScore ?? 0.05;
    const settings = this.getSettings();

    const rows = this.db
      .prepare('SELECT * FROM memories WHERE identifier = ? AND status != ?')
      .all(identifier, 'superseded');
    const records = rows.map((r) => this.rowToRecord(r));

    const queryEmb = await this.llm.embed(query, {
      embeddingProvider: settings.embeddingProvider,
      provider: settings.provider,
      apiKey: settings.apiKey,
      baseUrl: settings.baseUrl,
      embeddingModel: settings.embeddingModel,
    });
    const queryTokens = query
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 2);

    const scored: ScoredMemory[] = [];
    for (const rec of records) {
      const pub = this.toPublic(rec, settings);
      if (!includeFaded && pub.status === 'faded') continue;

      let semantic = 0;
      if (rec.embedding && rec.embedding.length === queryEmb.length) {
        semantic = this.llm.cosineSimilarity(queryEmb, rec.embedding);
      } else if (rec.embedding) {
        const localRec = this.llm.computeLocalEmbedding(`${rec.content} ${rec.category}`);
        const localQ = this.llm.computeLocalEmbedding(query);
        semantic = this.llm.cosineSimilarity(localQ, localRec);
      }

      const hay = `${rec.content} ${rec.rawText} ${rec.category} ${rec.topicKey ?? ''}`.toLowerCase();
      const lexicalHits = queryTokens.filter((t) => hay.includes(t)).length;
      const lexical = queryTokens.length > 0 ? lexicalHits / queryTokens.length : 0;

      const relevance = Math.min(1, semantic * 0.65 + lexical * 0.45);
      const recency = Math.pow(0.5, pub.ageDays / Math.max(1, settings.halfLifeDays * 1.6));
      const strengthScore = pub.effectiveStrength;
      const patternBoost = rec.source === 'pattern' ? 1.12 : 1.0;

      const finalScore = Math.min(
        1,
        (relevance * 0.62 + strengthScore * 0.28 + recency * 0.1) * patternBoost,
      );

      if (query && finalScore < minScore) continue;
      scored.push({
        ...pub,
        relevance: Number(relevance.toFixed(3)),
        recency: Number(recency.toFixed(3)),
        strengthScore: Number(strengthScore.toFixed(3)),
        finalScore: Number(finalScore.toFixed(3)),
      });
    }

    scored.sort((a, b) => b.finalScore - a.finalScore);
    return {
      identifier,
      query,
      results: scored.slice(0, limit),
    };
  }

  async context(dto: ContextDto) {
    const res = await this.retrieve({
      identifier: dto.identifier,
      query: dto.query,
      limit: dto.limit ?? 5,
      includeFaded: false,
      minScore: 0.08,
    });

    const reinforce = dto.reinforce !== false;
    if (reinforce && res.results.length > 0) {
      const now = new Date().toISOString();
      const stmt = this.db.prepare(
        'UPDATE memories SET access_count = access_count + 1, strength = MIN(1.0, strength + 0.08), last_accessed_at = ? WHERE id = ?',
      );
      for (const m of res.results) {
        stmt.run(now, m.id);
      }
      this.logActivity(
        dto.identifier,
        'recalled',
        `Kontext abgerufen (${res.results.length} Erinnerungen) für „${dto.query.slice(0, 50)}“`,
        res.results[0].id,
      );
    }

    const lines = res.results.map((m) => {
      const tag = m.source === 'pattern' ? 'MUSTER' : m.source === 'agent' ? 'AGENT' : 'NUTZER';
      return `- [${tag} | ${Math.round(m.finalScore * 100)}%] ${m.content}`;
    });

    const promptBlock =
      lines.length > 0
        ? `### Adaptive Memory Context (${dto.identifier})\n${lines.join('\n')}`
        : `### Adaptive Memory Context (${dto.identifier})\nKeine aktuellen relevanten Erinnerungen gefunden.`;

    return {
      identifier: dto.identifier,
      query: dto.query,
      result: promptBlock,
      citations: res.results,
      estimatedTokens: Math.ceil(promptBlock.length / 4),
    };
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

  deleteMemory(id: string, restorePrevious = false) {
    const rec = this.getRecordOrNull(id);
    if (!rec) throw new NotFoundException(`Erinnerung ${id} nicht gefunden`);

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

  simulateTimeJump(days: number) {
    const settings = this.getSettings();
    const nextOffset = Math.max(0, Math.min(365, settings.simulatedOffsetDays + days));
    const updated = this.updateSettings({ simulatedOffsetDays: nextOffset });
    this.logActivity(
      'system',
      'simulated',
      days === 0
        ? 'Zeitsimulation auf Heute zurückgesetzt'
        : `Zeitsimulation: ${days > 0 ? '+' : ''}${days} Tage (Gesamt: +${nextOffset} Tage)`,
      null,
    );
    return updated;
  }

  resetSimulation() {
    const updated = this.updateSettings({ simulatedOffsetDays: 0 });
    this.logActivity('system', 'simulated', 'Zeitsimulation auf Heute zurückgesetzt', null);
    return updated;
  }

  getStats() {
    const settings = this.getSettings();
    const rows = this.db.prepare('SELECT * FROM memories').all();
    const memories = rows.map((r) => this.toPublic(this.rowToRecord(r), settings));

    const current = memories.filter((m) => m.status === 'current').length;
    const superseded = memories.filter((m) => m.status === 'superseded').length;
    const faded = memories.filter((m) => m.status === 'faded').length;
    const patterns = memories.filter((m) => m.source === 'pattern').length;
    const userCount = new Set(memories.map((m) => m.identifier)).size;
    const totalRecalls = memories.reduce((s, m) => s + m.accessCount, 0);
    const avgStrength =
      memories.length > 0
        ? Number((memories.reduce((s, m) => s + m.effectiveStrength, 0) / memories.length).toFixed(2))
        : 0;

    // Ebbinghaus decay curve preview (0..180 days)
    const decayCurve = [0, 7, 14, 30, 45, 60, 90, 120, 150, 180].map((day) => {
      const unreinforced = Math.pow(0.5, day / Math.max(1, settings.halfLifeDays));
      const reinforced = Math.pow(0.5, day / Math.max(1, settings.halfLifeDays * 2.1));
      return {
        day,
        unreinforced: Number(unreinforced.toFixed(3)),
        reinforced: Number(reinforced.toFixed(3)),
      };
    });

    const categories: Record<string, number> = {};
    for (const m of memories) {
      categories[m.category] = (categories[m.category] ?? 0) + 1;
    }

    return {
      totalMemories: memories.length,
      current,
      superseded,
      faded,
      patterns,
      userCount,
      totalRecalls,
      avgStrength,
      simulatedOffsetDays: settings.simulatedOffsetDays,
      provider: settings.provider,
      model: settings.model,
      decayCurve,
      fadeThreshold: settings.fadeThreshold,
      categories: Object.entries(categories)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
    };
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

  listApiKeys(): { keys: ApiKeyPublic[] } {
    const rows = this.db
      .prepare('SELECT id, name, prefix, created_at, last_used_at FROM api_keys ORDER BY created_at DESC')
      .all();
    return {
      keys: rows.map((r: any) => ({
        id: r.id,
        name: r.name,
        prefix: r.prefix,
        createdAt: r.created_at,
        lastUsedAt: r.last_used_at,
      })),
    };
  }

  createApiKey(name: string) {
    const cleanName = (name || 'Neuer Schlüssel').trim().slice(0, 60);
    const id = `key_${crypto.randomBytes(5).toString('hex')}`;
    const rawKey = `mn_live_${crypto.randomBytes(18).toString('hex')}`;
    const prefix = `${rawKey.slice(0, 14)}…`;
    const hash = crypto.createHash('sha256').update(rawKey).digest('hex');
    const now = new Date().toISOString();

    this.db
      .prepare('INSERT INTO api_keys (id, name, prefix, key_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, cleanName, prefix, hash, now);

    return {
      id,
      name: cleanName,
      prefix,
      secret: rawKey,
      createdAt: now,
    };
  }

  deleteApiKey(id: string) {
    const info = this.db.prepare('DELETE FROM api_keys WHERE id = ?').run(id);
    if (!info.changes) throw new NotFoundException(`API-Key ${id} nicht gefunden`);
    return { deleted: true, id };
  }
}
