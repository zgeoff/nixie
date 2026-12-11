import { expect, test } from 'bun:test';
import type { ModelInput } from './model-input';
import { modelInputSchema } from './model-input';

test('it reads an input with each kind of block and message', () => {
  const input: ModelInput = {
    cacheKey: '00000000-0000-4000-8000-000000000001',
    system: 'You keep the garden log.',
    tools: [
      {
        name: 'beds.read',
        description: 'Reads one garden bed.',
        inputSchema: { type: 'object', properties: { bed: { type: 'string' } } },
      },
    ],
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'How is bed 3?' },
          { type: 'image', mediaType: 'image/png', sha256: 'a1'.repeat(32), bytes: 2048 },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: '', signature: 'sig-1', isRedacted: true },
          { type: 'call', id: 'call-7', name: 'beds.read', input: { bed: '3' } },
        ],
        source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
      },
      {
        role: 'result',
        call: 0,
        isError: false,
        content: [{ type: 'text', text: 'Bed 3 holds kale.' }],
      },
    ],
  };

  expect(modelInputSchema.parse(input)).toStrictEqual(input);
});

test('it reads a deferred tool and a result that loads it', () => {
  const input: ModelInput = {
    cacheKey: '00000000-0000-4000-8000-000000000001',
    system: 'You keep the garden log.',
    tools: [
      {
        name: 'mcp__nixie__beds_water',
        description: 'Waters one garden bed.',
        inputSchema: { type: 'object' },
        isDeferred: true,
      },
    ],
    messages: [
      {
        role: 'result',
        call: 0,
        isError: false,
        content: [{ type: 'text', text: 'mcp__nixie__beds_water' }],
        loads: ['mcp__nixie__beds_water'],
      },
    ],
  };

  expect(modelInputSchema.parse(input)).toStrictEqual(input);
});

test('it refuses a tool whose isDeferred is false', () => {
  expect(() =>
    modelInputSchema.parse({
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [
        {
          name: 'mcp__nixie__beds_water',
          description: 'Waters one garden bed.',
          inputSchema: { type: 'object' },
          isDeferred: false,
        },
      ],
      messages: [],
    }),
  ).toThrow();
});

test('it refuses a call block whose input is not an object', () => {
  expect(() =>
    modelInputSchema.parse({
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [],
      messages: [
        {
          role: 'assistant',
          content: [{ type: 'call', id: 'call-7', name: 'beds.read', input: ['3'] }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
      ],
    }),
  ).toThrow();
});

test('it refuses a result message whose call place is negative', () => {
  expect(() =>
    modelInputSchema.parse({
      cacheKey: '00000000-0000-4000-8000-000000000001',
      system: 'You keep the garden log.',
      tools: [],
      messages: [{ role: 'result', call: -1, isError: false, content: [] }],
    }),
  ).toThrow();
});
