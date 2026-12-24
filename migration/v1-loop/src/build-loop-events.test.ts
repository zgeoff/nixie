import { expect, test } from 'bun:test';
import { buildLoopEvents } from './build-loop-events.ts';

function setupTest() {
  let count = 0;

  return {
    options: {
      threadID: 'conversation',
      systemID: 'actor-system',
      newID: () => {
        count += 1;

        return `e-${count}`;
      },
    },
  };
}

test('it writes nothing for a thread v1 never read', () => {
  const ctx = setupTest();

  expect(buildLoopEvents({ summary: null, last: null }, ctx.options)).toStrictEqual([]);
});

test('it places the summary after a cursor at the message it covers, copying its v1 record, then a cursor at the newest message and an import clear', () => {
  const ctx = setupTest();

  const records = buildLoopEvents(
    {
      summary: {
        text: 'Robin asked about the market.',
        atMs: 4000,
        throughMessageID: 'm-1',
        eventID: 'h-4',
      },
      last: { messageID: 'm-3', atMs: 3000 },
    },
    ctx.options,
  );

  const subject = { type: 'agent.thread', id: 'conversation' };
  const empty = { kind: 'present', payload: {} } as const;

  expect(records).toStrictEqual([
    {
      eventID: 'e-1',
      atMs: 4000,
      actorID: 'actor-system',
      kind: 'agent.cursor',
      subject,
      clear: { messageID: 'm-1' },
      references: [],
      content: empty,
    },
    {
      eventID: 'e-2',
      atMs: 4000,
      actorID: 'actor-system',
      kind: 'agent.compacted',
      subject,
      clear: { turnID: null, requestID: null, zone: null },
      references: [{ role: 'copied-from', target: { type: 'event', id: 'h-4' } }],
      content: { kind: 'present', payload: { summary: 'Robin asked about the market.' } },
    },
    {
      eventID: 'e-3',
      atMs: 3000,
      actorID: 'actor-system',
      kind: 'agent.cursor',
      subject,
      clear: { messageID: 'm-3' },
      references: [],
      content: empty,
    },
    {
      eventID: 'e-4',
      atMs: 4000,
      actorID: 'actor-system',
      kind: 'agent.cleared',
      subject,
      clear: { reason: 'import' },
      references: [],
      content: empty,
    },
  ]);
});

test('it writes one cursor when the summary covers the newest message', () => {
  const ctx = setupTest();

  const records = buildLoopEvents(
    {
      summary: { text: 'All covered.', atMs: 4000, throughMessageID: 'm-3', eventID: 'h-4' },
      last: { messageID: 'm-3', atMs: 3000 },
    },
    ctx.options,
  );

  expect(records.map((record) => [record.kind, record.clear])).toStrictEqual([
    ['agent.cursor', { messageID: 'm-3' }],
    ['agent.compacted', { turnID: null, requestID: null, zone: null }],
    ['agent.cleared', { reason: 'import' }],
  ]);
});

test('it writes no summary cursor for a summary that covers no imported message', () => {
  const ctx = setupTest();

  const records = buildLoopEvents(
    {
      summary: {
        text: 'Before the messages.',
        atMs: 1000,
        throughMessageID: null,
        eventID: 'h-1',
      },
      last: { messageID: 'm-2', atMs: 2000 },
    },
    ctx.options,
  );

  expect(records.map((record) => [record.kind, record.clear])).toStrictEqual([
    ['agent.compacted', { turnID: null, requestID: null, zone: null }],
    ['agent.cursor', { messageID: 'm-2' }],
    ['agent.cleared', { reason: 'import' }],
  ]);
});

test('it writes the cursor and the clear alone when v1 kept no summary', () => {
  const ctx = setupTest();

  const records = buildLoopEvents(
    { summary: null, last: { messageID: 'm-1', atMs: 1000 } },
    ctx.options,
  );

  expect(records.map((record) => [record.kind, record.clear])).toStrictEqual([
    ['agent.cursor', { messageID: 'm-1' }],
    ['agent.cleared', { reason: 'import' }],
  ]);
});
