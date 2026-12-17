import { expect, test } from 'bun:test';
import { formatActivityEntry } from './format-activity-entry.ts';

test('it shows a settled hold with its operation and outcome', () => {
  expect(
    formatActivityEntry({
      seq: 12,
      atMs: 1000,
      kind: 'core.settled',
      actor: 'owner',
      subject: { type: 'hold', id: 'hold-7' },
      origin: 'native',
      erased: false,
      operation: 'notes.write',
      outcome: 'done',
    }),
  ).toStrictEqual({
    who: 'You',
    what: 'core.settled · notes.write → done',
    subject: 'hold hold-7',
    marks: [],
  });
});

test('it marks an imported entry whose words were erased', () => {
  expect(
    formatActivityEntry({
      seq: 3,
      atMs: 1000,
      kind: 'conversation.posted',
      actor: 'assistant',
      subject: { type: 'message', id: 'msg-1' },
      origin: 'imported',
      erased: true,
      operation: null,
      outcome: null,
    }),
  ).toStrictEqual({
    who: 'nixie',
    what: 'conversation.posted',
    subject: 'message msg-1',
    marks: ['imported', 'erased'],
  });
});
