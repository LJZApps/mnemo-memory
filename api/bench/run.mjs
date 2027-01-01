// Misst die Suche mit der echten Engine. Vorher `npm run build` ausführen.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
process.env.MODEL_DIR ??= path.resolve(import.meta.dirname, '../data/models');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mnemo-bench-'));
const { DatabaseService } = require('../dist/db/database.service.js');
const { EmbeddingService } = require('../dist/memory/embedding.service.js');
const { MemoryEngineService } = require('../dist/memory/memory-engine.service.js');

const { ContinuityService } = require('../dist/memory/continuity.service.js');

const { memories, questions, unanswerable } = JSON.parse(fs.readFileSync(new URL('recall.json', import.meta.url)));
const db = new DatabaseService();
const embeddings = new EmbeddingService();
const engine = new MemoryEngineService(db, embeddings);
const continuity = new ContinuityService(db, embeddings, engine);
const caller = { space: 'bench', client: null, areas: null };

try {
  const names = new Map();
  for (const [name, content] of Object.entries(memories)) {
    names.set((await engine.remember({ content, source: 'user' }, caller)).memory.id, name);
  }
  const ask = async (query) => (await engine.recall({ query }, caller)).map((m) => names.get(m.id) ?? 'pattern');

  let first = 0;
  let found = 0;
  let returned = 0;
  const started = performance.now();
  for (const [question, expected] of questions) {
    const hits = await ask(question);
    first += hits[0] === expected;
    found += hits.includes(expected);
    returned += hits.length;
    if (!hits.includes(expected)) console.log(`nicht gefunden: ${question} (${expected}), stattdessen: ${hits.join(', ') || 'nichts'}`);
  }
  const ms = (performance.now() - started) / questions.length;
  let silent = 0;
  for (const question of unanswerable) {
    const hits = await ask(question);
    silent += hits.length === 0;
    if (hits.length) console.log(`unnötig: ${question} → ${hits.join(', ')}`);
  }

  // Jede Notiz bekommt ein eigenes Gedächtnis, damit sie sich nicht gegenseitig beeinflussen.
  const reminders = JSON.parse(fs.readFileSync(new URL('reminders.json', import.meta.url)));
  let fired = 0;
  let falseAlarms = 0;
  let triggers = 0;
  for (const { cue, hits, misses } of reminders) {
    const own = { space: cue, client: null, areas: null };
    await continuity.remindWhen(cue, 'Notiz', own);
    for (const text of hits) fired += (await continuity.due(text, own)).length;
    for (const text of misses) falseAlarms += (await continuity.due(text, own)).length;
    triggers += hits.length;
  }

  const share = (n, all) => Math.round((n / all) * 100);
  const result = {
    'auf Platz 1 (%)': share(first, questions.length),
    'gefunden (%)': share(found, questions.length),
    'schweigt zu Recht (%)': share(silent, unanswerable.length),
    'Treffer pro Frage': Number((returned / questions.length).toFixed(1)),
    'Notiz taucht auf (%)': share(fired, triggers),
    'Fehlalarme': falseAlarms,
    'ms pro Frage': Math.round(ms),
  };
  console.table(result);
  if (first / questions.length < 0.9 || found / questions.length < 0.94 || silent / unanswerable.length < 0.6 || fired / triggers < 0.9) {
    console.error('Die Suche ist schlechter als der festgelegte Mindestwert.');
    process.exitCode = 1;
  }
} finally {
  db.onModuleDestroy();
  fs.rmSync(process.env.DATA_DIR, { recursive: true });
}
