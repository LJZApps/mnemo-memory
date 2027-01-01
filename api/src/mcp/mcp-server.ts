import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { MemoryEngineService } from '../memory/memory-engine.service';
import type { MemoryPublic } from '../memory/types';

const INSTRUCTIONS = `Mnemo is a long-term memory that persists across conversations.
- Call "recall" before answering when earlier preferences, facts or decisions could matter.
- Call "remember" when you learn something durable. Store one short, self-contained fact per call, in the user's language.
- When a fact changed, pass the id of the outdated memory as "replaces" instead of storing a contradiction.
- Never store passwords, tokens or other secrets.
Unused memories fade over time; recalling them keeps them alive.`;

const identifier = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .default('default')
  .describe('Whose memory to use, e.g. a user or project name. Memories are isolated per identifier. Omit for a single shared memory.');

const line = (m: MemoryPublic) => {
  const tags = [m.source, m.category, m.topicKey, m.status === 'current' ? null : m.status].filter(Boolean);
  return `- [${m.id}] ${m.content} (${tags.join(', ')}; ${m.createdAt.slice(0, 10)})`;
};

const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] });

export function createMcpServer(engine: MemoryEngineService): McpServer {
  const server = new McpServer({ name: 'mnemo', version: '1.0.0' }, { instructions: INSTRUCTIONS });

  server.registerTool(
    'remember',
    {
      title: 'Remember',
      description:
        'Store one durable fact. Returns similar existing memories, so you can spot duplicates or outdated facts.',
      inputSchema: {
        content: z.string().trim().min(1).max(2000).describe('One short, self-contained fact.'),
        identifier,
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
      const res = engine.remember(input);
      const out = [`Stored ${res.memory.id}.`];
      if (res.replaced) out.push(`Replaced ${res.replaced.id}: ${res.replaced.content}`);
      if (res.pattern) out.push(`Seen ${res.pattern.patternCount} times, condensed into pattern ${res.pattern.id}.`);
      if (res.similar.length) out.push('Similar memories:', ...res.similar.map(line));
      return text(out.join('\n'));
    },
  );

  server.registerTool(
    'recall',
    {
      title: 'Recall',
      description: 'Find the memories that best match a query, best first. Recalled memories are reinforced.',
      inputSchema: {
        query: z
          .string()
          .trim()
          .min(1)
          .max(1000)
          .describe('What you want to know. Matching is word-based: include likely keywords in the language of the memories.'),
        identifier,
        limit: z.number().int().min(1).max(25).default(6),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (input) => {
      const results = engine.recall(input);
      return text(results.length ? results.map(line).join('\n') : 'No memories found.');
    },
  );

  server.registerTool(
    'list_memories',
    {
      title: 'List memories',
      description: 'List stored memories, newest first, without reinforcing them.',
      inputSchema: {
        identifier,
        status: z.enum(['current', 'superseded', 'faded', 'all']).default('current'),
        limit: z.number().int().min(1).max(200).default(50),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ limit, ...filters }) => {
      const { memories, total } = engine.listMemories(filters);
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
      inputSchema: { id: z.string().min(1).describe('Memory id.'), identifier },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ id, identifier }) => {
      engine.deleteMemory(id, false, identifier);
      return text(`Deleted ${id}.`);
    },
  );

  return server;
}
