import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { DatabaseService } from '../db/database.service';
import type { Area } from './areas';
import { fromBlob, similarity, VECTOR_MODEL } from './embedding.service';
import { MemoryEngineService } from './memory-engine.service';
import { rejectSecrets } from './secrets';
import type { Caller, CareAction, CareChange, CareRun, MemoryPublic } from './types';

const BATCH = 25;
const NEIGHBOUR_MIN = 0.72;
const NEIGHBOURS = 4;

/**
 * Der Schlafmodus. Mnemo denkt nicht selbst: Es legt einer verbundenen KI Gruppen ähnlicher
 * Erinnerungen vor und setzt ihre Entscheidungen so um, dass sich jede einzeln zurücknehmen lässt.
 */
@Injectable()
export class CareService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly engine: MemoryEngineService,
  ) {}

  private get db() {
    return this.dbService.db;
  }

  /** Die nächste Portion noch nicht geprüfter Erinnerungen, jeweils mit ihren nächsten Nachbarn. */
  review(caller: Caller): { runId: string; groups: MemoryPublic[][]; remaining: number } | null {
    this.requireFullAccess(caller);
    const rows = this.db
      .prepare(
        `SELECT id, vector, cared_at FROM memories
         WHERE identifier = ? AND status != 'superseded' AND vector_model = ? ORDER BY created_at, id`,
      )
      .all(caller.space, VECTOR_MODEL)
      .map((r: any) => ({ id: r.id as string, vector: fromBlob(r.vector), cared: r.cared_at !== null }));
    const pending = rows.filter((r) => !r.cared);
    if (!pending.length) return null;

    const groupOf = new Map<string, Set<string>>();
    const join = (a: string, b: string) => {
      const merged = new Set([...(groupOf.get(a) ?? [a]), ...(groupOf.get(b) ?? [b])]);
      for (const id of merged) groupOf.set(id, merged);
    };
    const batch = pending.slice(0, BATCH);
    for (const seed of batch) {
      join(seed.id, seed.id);
      rows
        .filter((r) => r.id !== seed.id)
        .map((r) => ({ id: r.id, score: similarity(seed.vector, r.vector) }))
        .filter((r) => r.score >= NEIGHBOUR_MIN)
        .sort((a, b) => b.score - a.score)
        .slice(0, NEIGHBOURS)
        .forEach((r) => join(seed.id, r.id));
    }

    const runId = `run_${crypto.randomBytes(6).toString('hex')}`;
    this.dbService.transaction(() => {
      this.db.prepare('DELETE FROM care_runs WHERE space = ? AND finished_at IS NULL').run(caller.space);
      this.db
        .prepare('INSERT INTO care_runs (id, space, client, started_at, batch_json) VALUES (?, ?, ?, ?, ?)')
        .run(runId, caller.space, caller.client, new Date().toISOString(), JSON.stringify([...groupOf.keys()]));
    });
    return {
      runId,
      groups: [...new Set(groupOf.values())].map((ids) => [...ids].map((id) => this.engine.find(id)!)),
      remaining: pending.length - batch.length,
    };
  }

  /** Setzt alles um oder nichts. Erlaubt sind nur Erinnerungen aus der vorgelegten Portion. */
  async apply(runId: string, actions: CareAction[], caller: Caller): Promise<CareRun> {
    this.requireFullAccess(caller);
    const run = this.db
      .prepare('SELECT * FROM care_runs WHERE id = ? AND space = ? AND finished_at IS NULL')
      .get(runId, caller.space) as { batch_json: string } | undefined;
    if (!run) throw new NotFoundException(`Unknown or finished run ${runId}. Call tidy_review again.`);
    const batch = new Set<string>(JSON.parse(run.batch_json));

    const used = new Set<string>();
    actions.forEach((a, i) => {
      const fail = (message: string): never => {
        throw new BadRequestException(`Action ${i + 1} (${a.action}): ${message} Nothing was changed.`);
      };
      for (const id of a.ids) if (!batch.has(id)) fail(`${id} is not part of this review.`);
      if (new Set(a.ids).size !== a.ids.length) fail('ids must be unique.');
      if (a.action === 'sort' && !a.area) fail('area is required.');
      if ((a.action === 'merge' || a.action === 'insight') && !a.content?.trim()) fail('content is required.');
      if (a.action === 'merge' && a.ids.length < 2) fail('needs at least two ids.');
      if (a.action === 'merge' || a.action === 'retire') {
        for (const id of a.ids) {
          if (used.has(id)) fail(`${id} is already merged or retired by another action.`);
          used.add(id);
        }
      }
      rejectSecrets(a.content);
    });
    const vectors = await Promise.all(
      actions.map((a) => (a.action === 'merge' || a.action === 'insight' ? this.engine.vectorFor(a.content!) : null)),
    );

    return this.dbService.transaction(() => {
      const now = new Date().toISOString();
      const order = { sort: 0, insight: 1, merge: 2, retire: 3 };
      const changes: CareChange[] = actions
        .map((action, i) => ({ action, vector: vectors[i] }))
        .sort((a, b) => order[a.action.action] - order[b.action.action])
        .map(({ action, vector }) => this.perform(action, vector, caller, now));
      const care = this.db.prepare('UPDATE memories SET cared_at = ? WHERE id = ?');
      for (const id of batch) care.run(now, id);
      this.db
        .prepare('UPDATE care_runs SET finished_at = ?, changes_json = ? WHERE id = ?')
        .run(now, JSON.stringify(changes), runId);
      return this.runs(caller.space).find((r) => r.id === runId)!;
    });
  }

  private perform(a: CareAction, vector: Float32Array | null, caller: Caller, now: string): CareChange {
    const memories = a.ids.map((id) => {
      const m = this.engine.find(id);
      if (!m || m.status === 'superseded') throw new BadRequestException(`${id} changed in the meantime. Call tidy_review again.`);
      return m;
    });
    const change: CareChange = {
      action: a.action,
      reason: a.reason,
      before: memories.map((m) => ({ id: m.id, content: m.content, area: m.area })),
      after: a.content?.trim() ?? null,
      area: a.area ?? null,
      newId: null,
      undone: false,
    };
    if (a.action === 'sort') {
      for (const m of memories) this.engine.setArea(m.id, a.area!);
    } else if (a.action === 'retire') {
      for (const m of memories) this.engine.retire(m.id, null, a.reason, now);
    } else {
      const areas = new Set(memories.map((m) => m.area));
      const isMerge = a.action === 'merge';
      change.newId = this.engine.insertDerived(
        {
          content: a.content!.trim(),
          // Unterschiedliche Bereiche ohne klare Vorgabe bleiben unsortiert und damit verborgen.
          area: a.area ?? (areas.size === 1 ? [...areas][0] : null),
          category: a.category?.trim() || memories[0]?.category || 'Wissen',
          source: isMerge && memories.every((m) => m.source === 'user') ? 'user' : 'agent',
          pinned: isMerge && memories.some((m) => m.pinned),
          patternCount: isMerge ? Math.max(...memories.map((m) => m.patternCount)) : 1,
          // Für frühere Tage zeigt die Zeitreise weiterhin die Originale.
          validFrom: now,
          sourceIds: a.ids,
        },
        vector!,
        caller,
        now,
      );
      if (isMerge) for (const m of memories) this.engine.retire(m.id, change.newId, a.reason, now);
    }
    return change;
  }

  runs(space?: string): CareRun[] {
    return this.db
      .prepare(
        'SELECT * FROM care_runs WHERE finished_at IS NOT NULL AND (?1 IS NULL OR space = ?1) ORDER BY finished_at DESC LIMIT 60',
      )
      .all(space ?? null)
      .map((r: any) => ({
        id: r.id,
        space: r.space,
        client: r.client,
        finishedAt: r.finished_at,
        changes: JSON.parse(r.changes_json),
      }));
  }

  undo(runId: string, index: number): CareRun {
    return this.dbService.transaction(() => {
      const run = this.runs().find((r) => r.id === runId);
      const change = run?.changes[index];
      if (!run || !change) throw new NotFoundException('Änderung nicht gefunden.');
      if (change.undone) return run;
      if (change.newId) {
        const created = this.engine.find(change.newId);
        if (created?.status === 'superseded') {
          throw new BadRequestException('Der Eintrag wurde inzwischen weiter geändert. Nimm zuerst die neuere Änderung zurück.');
        }
        if (created) this.engine.remove(change.newId);
      }
      for (const old of change.before) {
        if (!this.engine.find(old.id)) continue;
        if (change.action === 'sort') this.engine.setArea(old.id, old.area as Area | null);
        if (change.action === 'merge' || change.action === 'retire') this.engine.reactivate(old.id);
      }
      change.undone = true;
      this.db.prepare('UPDATE care_runs SET changes_json = ? WHERE id = ?').run(JSON.stringify(run.changes), runId);
      return run;
    });
  }

  private requireFullAccess(caller: Caller) {
    if (caller.areas !== null) {
      throw new BadRequestException('Tidying needs access to all areas. The user can allow this in Mnemo under "Verbinden".');
    }
  }
}
