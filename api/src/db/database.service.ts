import { Injectable, OnModuleInit } from '@nestjs/common';
import { DatabaseSync } from 'node:sqlite';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { LlmProviderService } from '../memory/llm-provider.service';
import type { EngineSettings } from '../memory/types';

export const DEFAULT_SETTINGS: EngineSettings = {
  provider: 'local',
  model: 'mnemo-heuristic-v1',
  baseUrl: '',
  apiKey: '',
  embeddingProvider: 'auto',
  embeddingModel: 'local-ngram-128',
  halfLifeDays: 45,
  fadeThreshold: 0.25,
  patternThreshold: 3,
  enforceApiKeys: false,
  simulatedOffsetDays: 0,
};

@Injectable()
export class DatabaseService implements OnModuleInit {
  db!: DatabaseSync;
  private readonly dataDir: string;

  constructor(private readonly llm: LlmProviderService) {
    this.dataDir = path.resolve(process.cwd(), 'data');
  }

  onModuleInit() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const dbPath = path.join(this.dataDir, 'mnemo.sqlite');
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.createSchema();
    this.seedIfEmpty();
  }

  private createSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        identifier TEXT NOT NULL,
        content TEXT NOT NULL,
        raw_text TEXT NOT NULL,
        source TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'current',
        category TEXT NOT NULL DEFAULT 'Wissen',
        topic_key TEXT,
        confidence REAL NOT NULL DEFAULT 0.85,
        strength REAL NOT NULL DEFAULT 1.0,
        access_count INTEGER NOT NULL DEFAULT 0,
        replaces_id TEXT,
        superseded_by_id TEXT,
        pattern_count INTEGER NOT NULL DEFAULT 1,
        source_ids_json TEXT NOT NULL DEFAULT '[]',
        embedding_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_accessed_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_memories_identifier ON memories(identifier);
      CREATE INDEX IF NOT EXISTS idx_memories_status ON memories(status);
      CREATE INDEX IF NOT EXISTS idx_memories_topic ON memories(identifier, topic_key);

      CREATE TABLE IF NOT EXISTS activity_log (
        id TEXT PRIMARY KEY,
        identifier TEXT NOT NULL,
        type TEXT NOT NULL,
        summary TEXT NOT NULL,
        memory_id TEXT,
        meta_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_log(created_at DESC);

      CREATE TABLE IF NOT EXISTS api_keys (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        prefix TEXT NOT NULL,
        key_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_used_at TEXT
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );
    `);

    const row = this.db.prepare('SELECT value_json FROM settings WHERE key = ?').get('engine') as
      | { value_json: string }
      | undefined;
    if (!row) {
      this.db
        .prepare('INSERT INTO settings (key, value_json) VALUES (?, ?)')
        .run('engine', JSON.stringify(DEFAULT_SETTINGS));
    }
  }

  private daysAgo(days: number): string {
    return new Date(Date.now() - days * 86400000).toISOString();
  }

  private seedIfEmpty() {
    const countRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM memories').get() as { cnt: number };
    if (countRow.cnt > 0) return;

    const insertMem = this.db.prepare(`
      INSERT INTO memories (
        id, identifier, content, raw_text, source, status, category, topic_key,
        confidence, strength, access_count, replaces_id, superseded_by_id,
        pattern_count, source_ids_json, embedding_json, created_at, updated_at, last_accessed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const addMem = (m: {
      id: string;
      identifier: string;
      content: string;
      rawText: string;
      source: 'user' | 'agent' | 'pattern';
      status: 'current' | 'superseded' | 'faded';
      category: string;
      topicKey: string | null;
      confidence: number;
      strength: number;
      accessCount: number;
      replacesId?: string | null;
      supersededById?: string | null;
      patternCount?: number;
      sourceIds?: string[];
      createdDaysAgo: number;
      accessedDaysAgo: number;
    }) => {
      const emb = this.llm.computeLocalEmbedding(`${m.content} ${m.category} ${m.topicKey ?? ''}`);
      const created = this.daysAgo(m.createdDaysAgo);
      const accessed = this.daysAgo(m.accessedDaysAgo);
      insertMem.run(
        m.id,
        m.identifier,
        m.content,
        m.rawText,
        m.source,
        m.status,
        m.category,
        m.topicKey,
        m.confidence,
        m.strength,
        m.accessCount,
        m.replacesId ?? null,
        m.supersededById ?? null,
        m.patternCount ?? 1,
        JSON.stringify(m.sourceIds ?? []),
        JSON.stringify(emb),
        created,
        created,
        accessed,
      );
    };

    // Maya — Kaffeerösterei Kundin
    addMem({
      id: 'mem_maya_loc_old',
      identifier: 'maya',
      content: 'Wohnt in Bristol (Alte Lieferadresse)',
      rawText: 'Bitte sende die Bestellung an meine Wohnung in Bristol.',
      source: 'user',
      status: 'superseded',
      category: 'Profil',
      topicKey: 'location',
      confidence: 0.92,
      strength: 0.9,
      accessCount: 4,
      supersededById: 'mem_maya_loc_new',
      createdDaysAgo: 120,
      accessedDaysAgo: 62,
    });
    addMem({
      id: 'mem_maya_loc_new',
      identifier: 'maya',
      content: 'Wohnt jetzt in München (Maxvorstadt)',
      rawText: 'Ich bin umgezogen — bitte künftig an meine neue Adresse in München, Maxvorstadt liefern.',
      source: 'user',
      status: 'current',
      category: 'Profil',
      topicKey: 'location',
      confidence: 0.97,
      strength: 1.0,
      accessCount: 6,
      replacesId: 'mem_maya_loc_old',
      createdDaysAgo: 14,
      accessedDaysAgo: 1,
    });
    addMem({
      id: 'mem_maya_coffee_1',
      identifier: 'maya',
      content: 'Bestellt zwei Tüten Äthiopischen Espresso',
      rawText: 'Könnte ich wieder zwei Tüten von dem äthiopischen Kaffee haben?',
      source: 'user',
      status: 'current',
      category: 'Bestellung',
      topicKey: 'coffee_order',
      confidence: 0.95,
      strength: 0.96,
      accessCount: 8,
      createdDaysAgo: 28,
      accessedDaysAgo: 2,
    });
    addMem({
      id: 'mem_maya_pattern_grind',
      identifier: 'maya',
      content: 'Muster: Bevorzugt durchgängig feinen Espresso-Mahlgrad bei jeder Bestellung',
      rawText: 'Aus 3 Bestellungen verdichtet: feiner Mahlgrad, Siebträger, Espresso.',
      source: 'pattern',
      status: 'current',
      category: 'Präferenz',
      topicKey: 'grind_preference',
      confidence: 0.96,
      strength: 1.0,
      accessCount: 9,
      patternCount: 3,
      sourceIds: ['mem_maya_coffee_1'],
      createdDaysAgo: 10,
      accessedDaysAgo: 1,
    });
    addMem({
      id: 'mem_maya_agent_tip',
      identifier: 'maya',
      content: 'Agent vermutete, dass die Kaffeemühle nur gereinigt werden muss',
      rawText: 'Es könnte sein, dass deine Mühle einfach nur gereinigt werden muss.',
      source: 'agent',
      status: 'current',
      category: 'Support',
      topicKey: null,
      confidence: 0.72,
      strength: 0.78,
      accessCount: 1,
      createdDaysAgo: 18,
      accessedDaysAgo: 18,
    });
    addMem({
      id: 'mem_maya_faded_gift',
      identifier: 'maya',
      content: 'Fragte einmal nach Geschenkverpackung',
      rawText: 'Bietet ihr eigentlich auch Geschenkverpackungen an?',
      source: 'user',
      status: 'faded',
      category: 'Frage',
      topicKey: null,
      confidence: 0.81,
      strength: 0.21,
      accessCount: 0,
      createdDaysAgo: 145,
      accessedDaysAgo: 145,
    });

    // Daniel — Lern-Assistent
    addMem({
      id: 'mem_dan_exam_old',
      identifier: 'daniel',
      content: 'Prüfungstermin war ursprünglich am 18. Mai',
      rawText: 'Meine Matheprüfung ist am 18. Mai.',
      source: 'user',
      status: 'superseded',
      category: 'Termine',
      topicKey: 'exam_date',
      confidence: 0.9,
      strength: 0.85,
      accessCount: 3,
      supersededById: 'mem_dan_exam_new',
      createdDaysAgo: 55,
      accessedDaysAgo: 26,
    });
    addMem({
      id: 'mem_dan_exam_new',
      identifier: 'daniel',
      content: 'Prüfungstermin ist jetzt am 5. Juni',
      rawText: 'Gute Nachricht, die Prüfung wurde auf den 5. Juni verschoben.',
      source: 'user',
      status: 'current',
      category: 'Termine',
      topicKey: 'exam_date',
      confidence: 0.98,
      strength: 1.0,
      accessCount: 7,
      replacesId: 'mem_dan_exam_old',
      createdDaysAgo: 12,
      accessedDaysAgo: 1,
    });
    addMem({
      id: 'mem_dan_pattern_math',
      identifier: 'daniel',
      content: 'Muster: Hat bei Bruchrechnung unter Zeitdruck häufiger Konzentrationsfehler',
      rawText: 'Verdichtet aus 3 Lernsitzungen: Brüche + Timer.',
      source: 'pattern',
      status: 'current',
      category: 'Wissen',
      topicKey: 'study_focus',
      confidence: 0.93,
      strength: 0.94,
      accessCount: 5,
      patternCount: 3,
      createdDaysAgo: 7,
      accessedDaysAgo: 2,
    });
    addMem({
      id: 'mem_dan_lang',
      identifier: 'daniel',
      content: 'Bevorzugt kurze, schrittweise Erklärungen auf Deutsch',
      rawText: 'Erklär mir das bitte immer kurz und in Schritten auf Deutsch.',
      source: 'user',
      status: 'current',
      category: 'Präferenz',
      topicKey: 'language',
      confidence: 0.94,
      strength: 0.9,
      accessCount: 4,
      createdDaysAgo: 32,
      accessedDaysAgo: 3,
    });

    // Priya — B2B Support
    addMem({
      id: 'mem_priya_plan_old',
      identifier: 'priya',
      content: 'Nutzte den Starter-Tarif',
      rawText: 'Wir sind aktuell im Starter-Tarif.',
      source: 'user',
      status: 'superseded',
      category: 'Konto',
      topicKey: 'plan_tier',
      confidence: 0.89,
      strength: 0.8,
      accessCount: 2,
      supersededById: 'mem_priya_plan_new',
      createdDaysAgo: 90,
      accessedDaysAgo: 30,
    });
    addMem({
      id: 'mem_priya_plan_new',
      identifier: 'priya',
      content: 'Wechselte in den Team-Tarif',
      rawText: 'Wir haben letzte Woche auf den Team-Tarif geupgradet.',
      source: 'user',
      status: 'current',
      category: 'Konto',
      topicKey: 'plan_tier',
      confidence: 0.97,
      strength: 1.0,
      accessCount: 8,
      replacesId: 'mem_priya_plan_old',
      createdDaysAgo: 20,
      accessedDaysAgo: 1,
    });
    addMem({
      id: 'mem_priya_export',
      identifier: 'priya',
      content: 'Muster: CSV-Export schlägt seit dem Tarifwechsel diesen Monat dreimal fehl',
      rawText: 'Der Export ist schon wieder fehlgeschlagen – das dritte Mal seit Team-Plan.',
      source: 'pattern',
      status: 'current',
      category: 'Support',
      topicKey: 'export_bug',
      confidence: 0.96,
      strength: 0.98,
      accessCount: 6,
      patternCount: 3,
      createdDaysAgo: 4,
      accessedDaysAgo: 1,
    });
    addMem({
      id: 'mem_priya_deadline',
      identifier: 'priya',
      content: 'Braucht den Export-Fix vor dem Board-Bericht am Freitag',
      rawText: 'Ich brauche den Bericht zwingend für unser Board-Meeting am Freitag.',
      source: 'user',
      status: 'current',
      category: 'Termine',
      topicKey: 'deadline',
      confidence: 0.95,
      strength: 1.0,
      accessCount: 5,
      createdDaysAgo: 2,
      accessedDaysAgo: 0.5,
    });

    const insertAct = this.db.prepare(`
      INSERT INTO activity_log (id, identifier, type, summary, memory_id, meta_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const seedEvents: Array<{
      identifier: string;
      type: string;
      summary: string;
      memoryId: string | null;
      daysAgo: number;
    }> = [
      {
        identifier: 'priya',
        type: 'ingested',
        summary: 'Fakt gespeichert: „Braucht den Export-Fix vor dem Board-Bericht am Freitag“',
        memoryId: 'mem_priya_deadline',
        daysAgo: 2,
      },
      {
        identifier: 'priya',
        type: 'pattern',
        summary: 'Muster verdichtet (3×): CSV-Export schlägt seit Team-Tarif fehl',
        memoryId: 'mem_priya_export',
        daysAgo: 4,
      },
      {
        identifier: 'daniel',
        type: 'superseded',
        summary: 'Ersetzt: Prüfungstermin 18. Mai → 5. Juni',
        memoryId: 'mem_dan_exam_new',
        daysAgo: 12,
      },
      {
        identifier: 'maya',
        type: 'superseded',
        summary: 'Ersetzt: Wohnort Bristol → München (Maxvorstadt)',
        memoryId: 'mem_maya_loc_new',
        daysAgo: 14,
      },
      {
        identifier: 'maya',
        type: 'pattern',
        summary: 'Muster verdichtet (3×): Bevorzugt feinen Espresso-Mahlgrad',
        memoryId: 'mem_maya_pattern_grind',
        daysAgo: 10,
      },
      {
        identifier: 'maya',
        type: 'faded',
        summary: 'Verblasst: „Fragte einmal nach Geschenkverpackung“ (Score < 0.25)',
        memoryId: 'mem_maya_faded_gift',
        daysAgo: 18,
      },
    ];

    for (const ev of seedEvents) {
      insertAct.run(
        `act_${crypto.randomBytes(6).toString('hex')}`,
        ev.identifier,
        ev.type,
        ev.summary,
        ev.memoryId,
        '{}',
        this.daysAgo(ev.daysAgo),
      );
    }

    // Seed one demo API key
    const rawKey = `mn_live_demo_${crypto.randomBytes(12).toString('hex')}`;
    const hash = crypto.createHash('sha256').update(rawKey).digest('hex');
    this.db
      .prepare('INSERT INTO api_keys (id, name, prefix, key_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(`key_${crypto.randomBytes(5).toString('hex')}`, 'Lokale Entwicklung', rawKey.slice(0, 16) + '…', hash, this.daysAgo(14));
  }
}
