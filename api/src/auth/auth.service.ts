import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { DatabaseService } from '../db/database.service';
import { AREAS, DEFAULT_AREAS, isArea, type Area } from '../memory/areas';
import type { ApiKeyPublic, Caller, ConnectedApp } from '../memory/types';

const ENV_KEY_ID = 'env';
const DEFAULT_SPACE = 'default';
const CODE_TTL = 5 * 60_000;
const ACCESS_TTL = 60 * 60_000;
const REFRESH_TTL = 90 * 86_400_000;

const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
const secret = (prefix: string) => `${prefix}${crypto.randomBytes(32).toString('base64url')}`;
const same = (a: string, b: string) => crypto.timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));

export type ClientAuthMethod = 'none' | 'client_secret_post' | 'client_secret_basic';

export interface OAuthClient {
  id: string;
  name: string;
  redirectUris: string[];
  authMethod: ClientAuthMethod;
  secretHash: string | null;
}

interface PendingCode {
  clientId: string;
  keyId: string;
  redirectUri: string;
  challenge: string;
  expiresAt: number;
}

/** Schlüssel und die daraus abgeleiteten OAuth-Token. */
@Injectable()
export class AuthService {
  private readonly codes = new Map<string, PendingCode>();
  private readonly envKey = process.env.MNEMO_KEY?.trim() || null;

  constructor(private readonly dbService: DatabaseService) {
    if (this.envKey && this.envKey.length < 24) throw new Error('MNEMO_KEY muss mindestens 24 Zeichen lang sein.');
  }

  private get db() {
    return this.dbService.db;
  }

  /** Mit gesetztem MNEMO_KEY ist der Schutz immer aktiv. */
  isProtected(): boolean {
    return this.envKey !== null || this.dbService.readSettings().enforceApiKeys;
  }

  get lockedByEnv(): boolean {
    return this.envKey !== null;
  }

  /** Liest den Schlüssel oder das Token aus den Anfrage-Headern. */
  credential(headers: Record<string, any>): string | null {
    const bearer = /^Bearer\s+(.+)$/i.exec(headers.authorization ?? '')?.[1];
    return (bearer ?? headers['x-api-key'] ?? '').trim() || null;
  }

  /** Id des Schlüssels oder null, wenn er ungültig ist. */
  verifyKey(value: string | null): string | null {
    if (!value) return null;
    if (this.envKey && same(value, this.envKey)) return ENV_KEY_ID;
    const row = this.db
      .prepare('UPDATE api_keys SET last_used_at = ? WHERE key_hash = ? RETURNING id')
      .get(new Date().toISOString(), sha256(value)) as { id: string } | undefined;
    return row?.id ?? null;
  }

  /** Bestimmt für /mcp, wer anruft. Null, wenn der Zugriff geschützt und die Anmeldung ungültig ist. */
  identify(headers: Record<string, any>): Caller | null {
    const value = this.credential(headers);
    if (value) {
      const token = this.db
        .prepare(
          `SELECT t.key_id, c.name FROM oauth_tokens t LEFT JOIN oauth_clients c ON c.id = t.client_id
           WHERE t.token_hash = ? AND t.kind = 'access' AND t.expires_at > ?`,
        )
        .get(sha256(value), Date.now()) as { key_id: string; name: string | null } | undefined;
      const keyId = token?.key_id ?? this.verifyKey(value);
      if (keyId) {
        const key = this.db.prepare('SELECT name, space FROM api_keys WHERE id = ?').get(keyId) as
          | { name: string; space: string }
          | undefined;
        const space = key?.space ?? DEFAULT_SPACE;
        // Ein Schlüssel öffnet auch die Verwaltung und hat deshalb immer vollen Zugriff.
        if (!token) return { space, client: key?.name ?? null, areas: null };
        const app = token.name ?? 'Unbekannte App';
        return { space, client: app, areas: this.appAreas(space, app) };
      }
    }
    return this.isProtected() ? null : { space: DEFAULT_SPACE, client: null, areas: null };
  }

  // Freigaben gelten pro App-Name, damit sie ein erneutes Verbinden überstehen.

  private appAreas(space: string, app: string): Area[] | null {
    const row = this.db.prepare('SELECT areas_json FROM app_areas WHERE space = ? AND app = ?').get(space, app) as
      | { areas_json: string }
      | undefined;
    return row ? JSON.parse(row.areas_json).filter(isArea) : null;
  }

  /** Vorauswahl beim Verbinden: bekannte Apps behalten ihre Freigabe, neue starten eingeschränkt. */
  suggestedAreas(app: string): Area[] {
    const known = this.apps().filter((a) => a.name === app);
    if (!known.length) return DEFAULT_AREAS;
    return AREAS.filter((area) => known.every((a) => a.areas === null || a.areas.includes(area)));
  }

  setAppAreas(space: string, app: string, areas: unknown) {
    const chosen = AREAS.filter((area) => Array.isArray(areas) && areas.includes(area));
    if (chosen.length === AREAS.length) {
      this.db.prepare('DELETE FROM app_areas WHERE space = ? AND app = ?').run(space, app);
    } else {
      this.db
        .prepare(
          `INSERT INTO app_areas (space, app, areas_json) VALUES (?, ?, ?)
           ON CONFLICT (space, app) DO UPDATE SET areas_json = excluded.areas_json`,
        )
        .run(space, app, JSON.stringify(chosen));
    }
    return { name: app, space, areas: this.appAreas(space, app) };
  }

  spaceOfKey(keyId: string): string {
    const key = this.db.prepare('SELECT space FROM api_keys WHERE id = ?').get(keyId) as { space: string } | undefined;
    return key?.space ?? DEFAULT_SPACE;
  }

  /** Alle Apps mit gültiger Anmeldung. */
  apps(): ConnectedApp[] {
    return this.db
      .prepare(
        `SELECT DISTINCT c.name, COALESCE(k.space, ?) AS space FROM oauth_tokens t
         JOIN oauth_clients c ON c.id = t.client_id LEFT JOIN api_keys k ON k.id = t.key_id
         WHERE t.expires_at > ? ORDER BY c.name`,
      )
      .all(DEFAULT_SPACE, Date.now())
      .map((r: any) => ({ name: r.name, space: r.space, areas: this.appAreas(r.space, r.name) }));
  }

  disconnectApp(space: string, app: string) {
    const info = this.db
      .prepare(
        `DELETE FROM oauth_tokens WHERE client_id IN (SELECT id FROM oauth_clients WHERE name = ?)
         AND COALESCE((SELECT space FROM api_keys WHERE id = key_id), ?) = ?`,
      )
      .run(app, DEFAULT_SPACE, space);
    if (!info.changes) throw new NotFoundException(`${app} ist nicht verbunden`);
    return { disconnected: true };
  }

  listKeys(currentId: string | null): { keys: ApiKeyPublic[] } {
    const rows = this.db
      .prepare('SELECT id, name, prefix, space, created_at, last_used_at FROM api_keys ORDER BY created_at DESC')
      .all();
    return {
      keys: rows.map((r: any) => ({
        id: r.id,
        name: r.name,
        prefix: r.prefix,
        createdAt: r.created_at,
        lastUsedAt: r.last_used_at,
        current: r.id === currentId,
        space: r.space,
      })),
    };
  }

  createKey(name?: string, space?: string) {
    const cleanSpace = String(space ?? '').trim().slice(0, 60) || DEFAULT_SPACE;
    const cleanName = String(name ?? '').trim().slice(0, 60) || 'Neuer Schlüssel';
    const id = `key_${crypto.randomBytes(5).toString('hex')}`;
    const value = `mn_live_${crypto.randomBytes(18).toString('hex')}`;
    const prefix = `${value.slice(0, 14)}…`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare('INSERT INTO api_keys (id, name, prefix, key_hash, space, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, cleanName, prefix, sha256(value), cleanSpace, createdAt);
    return { id, name: cleanName, space: cleanSpace, prefix, secret: value, createdAt };
  }

  deleteKey(id: string, currentId: string | null) {
    if (this.isProtected() && id === currentId) {
      throw new BadRequestException('Mit diesem Schlüssel bist du gerade angemeldet.');
    }
    const info = this.db.prepare('DELETE FROM api_keys WHERE id = ?').run(id);
    if (!info.changes) throw new NotFoundException(`Schlüssel ${id} nicht gefunden`);
    this.db.prepare('DELETE FROM oauth_tokens WHERE key_id = ?').run(id);
    return { deleted: true, id };
  }

  registerClient(input: { name: string; redirectUris: string[]; authMethod: ClientAuthMethod }) {
    // Registrierungen, die nie zu einer Anmeldung führten, verfallen nach einem Tag.
    this.db
      .prepare('DELETE FROM oauth_clients WHERE created_at < ? AND id NOT IN (SELECT client_id FROM oauth_tokens)')
      .run(Date.now() - 86_400_000);
    const id = `client_${crypto.randomBytes(12).toString('hex')}`;
    const clientSecret = input.authMethod === 'none' ? null : secret('mn_cs_');
    this.db
      .prepare(
        'INSERT INTO oauth_clients (id, name, redirect_uris_json, auth_method, secret_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(id, input.name, JSON.stringify(input.redirectUris), input.authMethod, clientSecret && sha256(clientSecret), Date.now());
    return { id, clientSecret };
  }

  getClient(id: string): OAuthClient | null {
    const row = this.db.prepare('SELECT * FROM oauth_clients WHERE id = ?').get(id) as any;
    return row
      ? {
          id: row.id,
          name: row.name,
          redirectUris: JSON.parse(row.redirect_uris_json),
          authMethod: row.auth_method,
          secretHash: row.secret_hash,
        }
      : null;
  }

  checkClientSecret(client: OAuthClient, value: string | undefined): boolean {
    return client.secretHash === null || (Boolean(value) && sha256(value!) === client.secretHash);
  }

  issueCode(input: Omit<PendingCode, 'expiresAt'>): string {
    const now = Date.now();
    for (const [key, pending] of this.codes) if (pending.expiresAt < now) this.codes.delete(key);
    const code = secret('');
    this.codes.set(code, { ...input, expiresAt: now + CODE_TTL });
    return code;
  }

  exchangeCode(input: { code: string; clientId: string; redirectUri?: string; verifier: string }) {
    const pending = this.codes.get(input.code);
    this.codes.delete(input.code);
    if (!pending || pending.expiresAt < Date.now() || pending.clientId !== input.clientId) return null;
    if (input.redirectUri && input.redirectUri !== pending.redirectUri) return null;
    const challenge = crypto.createHash('sha256').update(input.verifier).digest('base64url');
    if (challenge !== pending.challenge || !this.keyExists(pending.keyId)) return null;
    return this.issueTokens(pending.clientId, pending.keyId);
  }

  refresh(token: string, clientId: string) {
    const row = this.db
      .prepare(
        "DELETE FROM oauth_tokens WHERE token_hash = ? AND client_id = ? AND kind = 'refresh' AND expires_at > ? RETURNING key_id",
      )
      .get(sha256(token), clientId, Date.now()) as { key_id: string } | undefined;
    return row && this.keyExists(row.key_id) ? this.issueTokens(clientId, row.key_id) : null;
  }

  private keyExists(id: string): boolean {
    if (id === ENV_KEY_ID) return this.envKey !== null;
    return Boolean(this.db.prepare('SELECT 1 FROM api_keys WHERE id = ?').get(id));
  }

  private issueTokens(clientId: string, keyId: string) {
    const now = Date.now();
    this.db.prepare('DELETE FROM oauth_tokens WHERE expires_at < ?').run(now);
    const access = secret('mn_at_');
    const refresh = secret('mn_rt_');
    const insert = this.db.prepare(
      'INSERT INTO oauth_tokens (token_hash, kind, client_id, key_id, expires_at) VALUES (?, ?, ?, ?, ?)',
    );
    insert.run(sha256(access), 'access', clientId, keyId, now + ACCESS_TTL);
    insert.run(sha256(refresh), 'refresh', clientId, keyId, now + REFRESH_TTL);
    return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL / 1000, refresh_token: refresh, scope: 'memory' };
  }
}
