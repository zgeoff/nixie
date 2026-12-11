import { expect, test } from 'bun:test';
import { buildMockTranscriptOpenedRecord } from './build-mock-transcript-opened-record';

test('it builds a readable opening record, and lets a test override its system prompt', () => {
  expect(
    buildMockTranscriptOpenedRecord({ sequence: 7, system: 'You water the beds.' }),
  ).toStrictEqual({
    sequence: 7,
    recordedAt: expect.any(Date),
    kind: 'model.transcript_opened',
    thread: 'conversation',
    stepKey: null,
    parent: null,
    contentSource: null,
    decision: null,
    promptCause: null,
    approval: null,
    definitions: { snapshotHash: expect.any(String) },
    payload: {
      model: 'claude-test-1',
      profile: 'chat-direct',
      reason: 'first',
      summary: null,
      cacheKey: '00000000-0000-4000-8000-000000000001',
      systemHash: 'ab'.repeat(32),
      toolsHash: 'cd'.repeat(32),
    },
    erasable: {
      status: 'readable',
      fields: {
        system: 'You water the beds.',
        tools: [
          { name: 'beds.read', description: 'Reads one bed.', inputSchema: { type: 'object' } },
        ],
        messages: [{ role: 'user', content: [{ type: 'text', text: 'The garden log so far.' }] }],
      },
    },
  });
});

test('it builds an opening record at the time a test gives', () => {
  const record = buildMockTranscriptOpenedRecord({
    recordedAt: new Date('2026-03-01T08:00:00Z'),
  });

  expect(record.recordedAt).toStrictEqual(new Date('2026-03-01T08:00:00Z'));
});

test('it builds an opening record for the reason a test gives', () => {
  const record = buildMockTranscriptOpenedRecord({ reason: 'compaction' });

  expect(record.payload['reason']).toBe('compaction');
});

test('it builds an opening record whose tools a test marks as deferred', () => {
  const record = buildMockTranscriptOpenedRecord({
    tools: [
      {
        name: 'mcp__nixie__beds_water',
        description: 'Waters one bed.',
        inputSchema: { type: 'object' },
        isDeferred: true,
      },
    ],
  });

  expect(record.erasable).toStrictEqual({
    status: 'readable',
    fields: {
      system: 'You keep the garden log.',
      tools: [
        {
          name: 'mcp__nixie__beds_water',
          description: 'Waters one bed.',
          inputSchema: { type: 'object' },
          isDeferred: true,
        },
      ],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'The garden log so far.' }] }],
    },
  });
});
