import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { collectLoopMismatches } from './collect-loop-mismatches.ts';
import type { FoundLoopEvent } from './collect-loop-mismatches.ts';

function setupTest() {
  const subject = { type: 'agent.thread', id: 'conversation' };

  return {
    expected: (kind: string, clear: JsonObject, payload: Record<string, string>): ImportRecord => ({
      eventID: '',
      atMs: 4000,
      actorID: 'system/history',
      kind,
      subject,
      clear,
      references: [],
      content: { kind: 'present', payload },
    }),
    found: (
      kind: string,
      clear: FoundLoopEvent['clear'],
      payload: Record<string, string> | null,
    ): FoundLoopEvent => ({
      atMs: 4000,
      actorID: 'system/history',
      kind,
      clear,
      references: [],
      payload,
    }),
  };
}

test('it finds no mismatch when every event holds what v1 gives', () => {
  const ctx = setupTest();

  expect(
    collectLoopMismatches(
      [
        ctx.expected('agent.cursor', { messageID: 'm-3' }, {}),
        ctx.expected('agent.cleared', { reason: 'import' }, {}),
      ],
      [
        ctx.found('agent.cursor', { messageID: 'm-3' }, {}),
        ctx.found('agent.cleared', { reason: 'import' }, {}),
      ],
    ),
  ).toStrictEqual([]);
});

test.each([
  {
    title: 'a cursor on the wrong message',
    found: [{ kind: 'agent.cursor', clear: { messageID: 'm-2' }, payload: {} }],
    detail: "agent.cursor has another clear than v1's records give",
  },
  {
    title: 'the wrong summary text',
    found: [
      {
        kind: 'agent.cursor',
        clear: { messageID: 'm-3' },
        payload: { summary: 'Something else.' },
      },
    ],
    detail: "agent.cursor has another payload than v1's records give",
  },
  {
    title: 'a missing event',
    found: [],
    detail: 'expected agent.cursor, found none',
  },
])('it reports $title', (row) => {
  const ctx = setupTest();
  const found = row.found.map((event) => ctx.found(event.kind, event.clear, event.payload));

  expect(
    collectLoopMismatches([ctx.expected('agent.cursor', { messageID: 'm-3' }, {})], found),
  ).toStrictEqual([{ what: 'loop event 1 of 1', detail: row.detail }]);
});

test('it reports an event that the agent can not read, though it holds what the import wrote', () => {
  const ctx = setupTest();

  expect(
    collectLoopMismatches(
      [ctx.expected('agent.cursor', { message: 'm-3' }, {})],
      [ctx.found('agent.cursor', { message: 'm-3' }, {})],
    ),
  ).toStrictEqual([
    {
      what: 'loop event 1 of 1',
      detail: "the agent can't read it: agent.cursor has no usable messageID",
    },
  ]);
});

test('it reports an event of a kind that the agent does not know', () => {
  const ctx = setupTest();

  expect(
    collectLoopMismatches(
      [ctx.expected('agent.cursor', { messageID: 'm-3' }, {})],
      [ctx.found('agent.other', { messageID: 'm-3' }, {})],
    ),
  ).toStrictEqual([
    { what: 'loop event 1 of 1', detail: "agent.cursor has another kind than v1's records give" },
  ]);
});

test('it reports an event the import should not hold', () => {
  const ctx = setupTest();

  expect(
    collectLoopMismatches([], [ctx.found('agent.cleared', { reason: 'import' }, {})]),
  ).toStrictEqual([
    { what: 'loop event 1 of 0', detail: 'expected no event, found agent.cleared' },
  ]);
});
