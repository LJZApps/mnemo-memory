import { Injectable, OnModuleInit } from '@nestjs/common';
import { DatabaseSync } from 'node:sqlite';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { EMBEDDING_DIMS, embed } from '../memory/embedding';
import type { EngineSettings } from '../memory/types';

export const DEFAULT_SETTINGS: EngineSettings = {
  halfLifeDays: 45,
  fadeThreshold: 0.25,
  patternThreshold: 3,
  enforceApiKeys: false,
};

@Injectable()
export class DatabaseService implements OnModuleInit {
  db!: DatabaseSync;
  private readonly dataDir: string;

  constructor() {
    this.dataDir = path.resolve(process.cwd(), 'data');
  }

  onModuleInit() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const dbPath = path.join(this.dataDir, 'mnemo.sqlite');
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.createSchema();
    this.dropProviderData();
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

      CREATE TABLE IF NOT EXISTS oauth_clients (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        redirect_uris_json TEXT NOT NULL,
        auth_method TEXT NOT NULL,
        secret_hash TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS oauth_tokens (
        token_hash TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        client_id TEXT NOT NULL,
        key_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL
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

  readSettings(): EngineSettings {
    const row = this.db.prepare('SELECT value_json FROM settings WHERE key = ?').get('engine') as { value_json: string };
    return JSON.parse(row.value_json);
  }

  /** Ältere Datenbanken: Provider-Einstellungen samt API-Key entfernen, fremde Vektoren lokal neu berechnen. */
  private dropProviderData() {
    const row = this.db.prepare('SELECT value_json FROM settings WHERE key = ?').get('engine') as { value_json: string };
    let stored: Record<string, unknown> = {};
    try {
      stored = JSON.parse(row.value_json) ?? {};
    } catch {
      // Unlesbare Einstellungen fallen auf die Standardwerte zurück.
    }
    const clean = Object.fromEntries(
      Object.entries(DEFAULT_SETTINGS).map(([key, fallback]) => [key, stored[key] ?? fallback]),
    );
    this.db.exec('PRAGMA secure_delete = ON;');
    this.db.prepare('UPDATE settings SET value_json = ? WHERE key = ?').run(JSON.stringify(clean), 'engine');
    // Sonst bliebe ein alter API-Key im Write-Ahead-Log lesbar.
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');

    const foreign = this.db
      .prepare(
        `SELECT id, content, category, topic_key FROM memories
         WHERE embedding_json IS NULL OR json_array_length(embedding_json) != ?`,
      )
      .all(EMBEDDING_DIMS) as Array<{ id: string; content: string; category: string; topic_key: string | null }>;
    const update = this.db.prepare('UPDATE memories SET embedding_json = ? WHERE id = ?');
    for (const m of foreign) {
      update.run(JSON.stringify(embed(`${m.content} ${m.category} ${m.topic_key ?? ''}`)), m.id);
    }
  }
}
