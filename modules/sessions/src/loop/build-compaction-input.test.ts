import { expect, test } from 'bun:test';
import type { ModelInput } from '@heynixie/wire/loop';
import { buildCompactionInput } from './build-compaction-input';

function setupTest() {
  return {
    source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
    base: {
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [
        { name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } },
      ],
    },
  };
}

test('it keeps the cache key, the system prompt, the tools and every message, then adds the instruction as a user message after an assistant message', () => {
  const ctx = setupTest();

  const input: ModelInput = {
    ...ctx.base,
    messages: [
      {
        role: 'user',
        content: [{ type: 'text', text: '<message>What grows in bed 3?</message>' }],
      },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'Read the bed first.' },
          { type: 'text', text: 'Let me look.' },
          { type: 'call', id: 'call-1', name: 'beds.read', input: { bed: 3 } },
        ],
        source: ctx.source,
      },
      { role: 'result', call: 0, isError: false, content: [{ type: 'text', text: 'kale' }] },
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'Kale grows there.' }],
        source: ctx.source,
      },
    ],
  };

  const built = buildCompactionInput(input, 'Sum up the conversation.');

  expect(built).toStrictEqual({
    ...input,
    messages: [
      ...input.messages,
      { role: 'user', content: [{ type: 'text', text: 'Sum up the conversation.' }] },
    ],
  });
});

test('it adds the instruction after a tool result as a user message of its own', () => {
  const ctx = setupTest();

  const input: ModelInput = {
    ...ctx.base,
    messages: [
      {
        role: 'assistant',
        content: [{ type: 'call', id: 'call-1', name: 'beds.read', input: { bed: 3 } }],
        source: ctx.source,
      },
      { role: 'result', call: 0, isError: false, content: [{ type: 'text', text: 'kale' }] },
    ],
  };

  const built = buildCompactionInput(input, 'Sum up the conversation.');

  expect(built.messages).toStrictEqual([
    ...input.messages,
    { role: 'user', content: [{ type: 'text', text: 'Sum up the conversation.' }] },
  ]);
});

test('it adds the instruction to a user message that ends the transcript as one more text block and keeps each message before it', () => {
  const ctx = setupTest();

  const input: ModelInput = {
    ...ctx.base,
    messages: [
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'Kale grows there.' }],
        source: ctx.source,
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'The plan for bed 3.' },
          { type: 'image', mediaType: 'image/png', sha256: 'a'.repeat(64), bytes: 2048 },
        ],
      },
    ],
  };

  const built = buildCompactionInput(input, 'Sum up the conversation.');

  expect(built.messages).toStrictEqual([
    ...input.messages.slice(0, -1),
    {
      role: 'user',
      content: [
        { type: 'text', text: 'The plan for bed 3.' },
        { type: 'image', mediaType: 'image/png', sha256: 'a'.repeat(64), bytes: 2048 },
        { type: 'text', text: 'Sum up the conversation.' },
      ],
    },
  ]);
});

test('it leaves the input it was given unchanged', () => {
  const ctx = setupTest();

  const input: ModelInput = {
    ...ctx.base,
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello.' }] }],
  };

  buildCompactionInput(input, 'Sum up the conversation.');

  expect(input.messages).toStrictEqual([
    { role: 'user', content: [{ type: 'text', text: 'Hello.' }] },
  ]);
});
