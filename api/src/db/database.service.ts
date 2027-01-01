import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { DatabaseSync } from 'node:sqlite';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { EngineSettings } from '../memory/types';

export const DEFAULT_SETTINGS: EngineSettings = {
  halfLifeDays: 45,
  fadeThreshold: 0.25,
  patternThreshold: 3,
  enforceApiKeys: false,
};

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly db: DatabaseSync;
  private readonly backupTimer: NodeJS.Timeout;
  private readonly dataDir: string;

  constructor() {
    this.dataDir = path.resolve(process.env.DATA_DIR ?? 'data');
    fs.mkdirSync(this.dataDir, { recursive: true });
    const dbPath = path.join(this.dataDir, 'mnemo.sqlite');
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.createSchema();
    this.dropProviderData();
    this.backup();
    this.backupTimer = setInterval(() => this.backup(), 3_600_000).unref();
  }

  onModuleDestroy() {
    clearInterval(this.backupTimer);
    this.db.close();
  }

  /** Legt höchstens einmal am Tag einen in sich stimmigen Schnappschuss an und behält die letzten sieben. */
  private backup() {
    try {
      const dir = path.join(this.dataDir, 'backups');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `mnemo-${new Date().toISOString().slice(0, 10)}.sqlite`);
      if (fs.existsSync(file)) return;
      fs.rmSync(`${file}.tmp`, { force: true });
      this.db.prepare('VACUUM INTO ?').run(`${file}.tmp`);
      fs.renameSync(`${file}.tmp`, file);
      const old = fs.readdirSync(dir).filter((f) => /^mnemo-[\d-]+\.sqlite$/.test(f)).sort().slice(0, -7);
      for (const name of old) fs.rmSync(path.join(dir, name));
    } catch (err) {
      console.error('Backup fehlgeschlagen:', err);
    }
  }

  /** Alles oder nichts. */
  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  private addColumn(table: string, column: string, definition: string) {
    const columns = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!columns.some((c) => c.name === column)) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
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

      CREATE TABLE IF NOT EXISTS handoffs (
        id TEXT PRIMARY KEY,
        space TEXT NOT NULL,
        title TEXT NOT NULL,
        state TEXT NOT NULL,
        next_step TEXT NOT NULL,
        decisions_json TEXT NOT NULL,
        client TEXT,
        created_at TEXT NOT NULL,
        resumed_at TEXT,
        resumed_by TEXT,
        vector BLOB,
        vector_model TEXT
      );

      CREATE TABLE IF NOT EXISTS reminders (
        id TEXT PRIMARY KEY,
        space TEXT NOT NULL,
        cue TEXT NOT NULL,
        content TEXT NOT NULL,
        client TEXT,
        created_at TEXT NOT NULL,
        vector BLOB,
        vector_model TEXT
      );

      CREATE TABLE IF NOT EXISTS app_areas (
        space TEXT NOT NULL,
        app TEXT NOT NULL,
        areas_json TEXT NOT NULL,
        PRIMARY KEY (space, app)
      );

      CREATE TABLE IF NOT EXISTS care_runs (
        id TEXT PRIMARY KEY,
        space TEXT NOT NULL,
        client TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        batch_json TEXT NOT NULL,
        changes_json TEXT NOT NULL DEFAULT '[]'
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );
    `);

    this.addColumn('memories', 'vector', 'BLOB');
    this.addColumn('memories', 'vector_model', 'TEXT');
    this.addColumn('memories', 'client', 'TEXT');
    this.addColumn('memories', 'pinned', 'INTEGER NOT NULL DEFAULT 0');
    this.addColumn('memories', 'area', 'TEXT');
    this.addColumn('memories', 'valid_from', 'TEXT');
    this.addColumn('memories', 'valid_to', 'TEXT');
    this.addColumn('memories', 'change_reason', 'TEXT');
    this.addColumn('memories', 'cared_at', 'TEXT');
    this.addColumn('handoffs', 'area', 'TEXT');
    this.addColumn('reminders', 'area', 'TEXT');
    this.addColumn('api_keys', 'space', "TEXT NOT NULL DEFAULT 'default'");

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

  /** Ältere Datenbanken: Provider-Einstellungen samt API-Key entfernen. */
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
  }
}
