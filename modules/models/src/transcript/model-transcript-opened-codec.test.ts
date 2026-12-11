import { expect, test } from 'bun:test';
import type { z } from 'zod';
import {
  modelTranscriptOpenedCodec,
  transcriptOpenedFieldsSchema,
} from './model-transcript-opened-codec';

test('it decodes the payload a writer encodes', () => {
  const payload = modelTranscriptOpenedCodec.encode({
    model: 'claude-test-1',
    profile: 'chat-direct',
    reason: 'compaction',
    summary: 812,
    cacheKey: '00000000-0000-4000-8000-000000000001',
    systemHash: 'ab'.repeat(32),
    toolsHash: 'cd'.repeat(32),
  });

  expect(modelTranscriptOpenedCodec.decode(payload)).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    reason: 'compaction',
    summary: 812,
    cacheKey: '00000000-0000-4000-8000-000000000001',
    systemHash: 'ab'.repeat(32),
    toolsHash: 'cd'.repeat(32),
  });
});

test('it refuses the system prompt in the payload', () => {
  expect(() =>
    modelTranscriptOpenedCodec.parse({
      model: 'claude-test-1',
      profile: 'chat-direct',
      reason: 'first',
      summary: null,
      cacheKey: '00000000-0000-4000-8000-000000000001',
      systemHash: 'ab'.repeat(32),
      toolsHash: 'cd'.repeat(32),
      system: 'You keep the garden log.',
    }),
  ).toThrow(/system/u);
});

test('it refuses a hash that is not a SHA-256 digest', () => {
  expect(() =>
    modelTranscriptOpenedCodec.parse({
      model: 'claude-test-1',
      profile: 'chat-direct',
      reason: 'first',
      summary: null,
      cacheKey: '00000000-0000-4000-8000-000000000001',
      systemHash: 'water the beds',
      toolsHash: 'cd'.repeat(32),
    }),
  ).toThrow(/systemHash/u);
});

test('it reads the erasable fields of an opening', () => {
  const fields: z.output<typeof transcriptOpenedFieldsSchema> = {
    system: 'You keep the garden log.',
    tools: [{ name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } }],
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Summary: kale is in.' }] }],
  };

  expect(transcriptOpenedFieldsSchema.parse(fields)).toStrictEqual(fields);
});

test('it reads a deferred tool in the erasable fields of an opening', () => {
  const fields: z.output<typeof transcriptOpenedFieldsSchema> = {
    system: 'You keep the garden log.',
    tools: [
      {
        name: 'mcp__nixie__beds_water',
        description: 'Waters one bed.',
        inputSchema: { type: 'object' },
        isDeferred: true,
      },
    ],
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Summary: kale is in.' }] }],
  };

  expect(transcriptOpenedFieldsSchema.parse(fields)).toStrictEqual(fields);
});
