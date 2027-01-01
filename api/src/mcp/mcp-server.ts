import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { MemoryEngineService } from '../memory/memory-engine.service';
import type { Caller, MemoryPublic } from '../memory/types';

const INSTRUCTIONS = `Mnemo is a long-term memory that persists across conversations and is shared by all of the user's AI apps.
- Call "recall" before answering when earlier preferences, facts or decisions could matter.
- Call "remember" when you learn something durable. Store one short, self-contained fact per call, in the user's language.
- When a fact changed, pass the id of the outdated memory as "replaces" instead of storing a contradiction.
- Never store passwords, tokens or other secrets.
Unused memories fade over time; recalling them keeps them alive.`;

const line = (m: MemoryPublic) => {
  const tags = [m.source, m.client && `via ${m.client}`, m.category, m.topicKey, m.status === 'current' ? null : m.status].filter(Boolean);
  return `- [${m.id}] ${m.content} (${tags.join(', ')}; ${m.createdAt.slice(0, 10)})`;
};

const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] });

export function createMcpServer(engine: MemoryEngineService, caller: Caller): McpServer {
  const server = new McpServer({ name: 'mnemo', version: '1.0.0' }, { instructions: INSTRUCTIONS });

  server.registerTool(
    'remember',
    {
      title: 'Remember',
      description:
        'Store one durable fact. Returns related memories, so you can spot duplicates or outdated facts.',
      inputSchema: {
        content: z.string().trim().min(1).max(2000).describe('One short, self-contained fact.'),
        source: z
          .enum(['user', 'agent'])
          .default('user')
          .describe('"user" if the user stated it, "agent" if it is your own assumption.'),
        category: z.string().trim().max(40).optional().describe('Short label, e.g. Profile, Preference, Date, Project.'),
        topic: z.string().trim().max(60).optional().describe('Stable snake_case key for the subject, e.g. location.'),
        replaces: z.string().optional().describe('Id of the memory this fact makes outdated.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (input) => {
      const res = await engine.remember(input, caller);
      if (res.alreadyKnown) return text(`Already known, refreshed ${res.memory.id}.`);
      const out = [`Stored ${res.memory.id}.`];
      if (res.replaced) out.push(`Replaced ${res.replaced.id}: ${res.replaced.content}`);
      if (res.pattern) out.push(`Seen ${res.pattern.patternCount} times, condensed into pattern ${res.pattern.id}.`);
      if (res.similar.length) out.push('Related memories. If one is now outdated or says the same, tidy up with "forget":', ...res.similar.map(line));
      return text(out.join('\n'));
    },
  );

  server.registerTool(
    'recall',
    {
      title: 'Recall',
      description: 'Search memories by meaning, best match first. Works across languages. Returns nothing if nothing fits.',
      inputSchema: {
        query: z
          .string()
          .trim()
          .min(1)
          .max(1000)
          .describe('One question or topic in natural language. Make separate calls for separate topics.'),
        limit: z.number().int().min(1).max(25).default(6),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (input) => {
      const results = await engine.recall(input, caller);
      return text(results.length ? results.map(line).join('\n') : 'Nothing relevant is stored.');
    },
  );

  server.registerTool(
    'list_memories',
    {
      title: 'List memories',
      description: 'List stored memories, newest first, without reinforcing them.',
      inputSchema: {
        status: z.enum(['current', 'superseded', 'faded', 'all']).default('current'),
        limit: z.number().int().min(1).max(200).default(50),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ limit, status }) => {
      const { memories, total } = engine.listMemories({ identifier: caller.space, status });
      if (!total) return text('No memories found.');
      const more = total > limit ? [`(${total - limit} more)`] : [];
      return text([...memories.slice(0, limit).map(line), ...more].join('\n'));
    },
  );

  server.registerTool(
    'forget',
    {
      title: 'Forget',
      description: 'Permanently delete one memory. Use "remember" with "replaces" if the fact merely changed.',
      inputSchema: { id: z.string().min(1).describe('Memory id.') },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      engine.deleteMemory(id, false, caller.space);
      return text(`Deleted ${id}.`);
    },
  );

  return server;
}
