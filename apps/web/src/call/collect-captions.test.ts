import { expect, test } from 'bun:test';
import { collectCaptions } from './collect-captions';

test('it captions what the user said and what the speech layer said, in order, and nothing else', () => {
  const recordedAt = new Date('2026-12-08T10:00:00Z');

  const records = [
    { kind: 'call.spoke', sequence: 4, thread: 't1', recordedAt, message: { text: 'Hi there!' } },
    {
      kind: 'owner_message',
      sequence: 5,
      thread: 't1',
      recordedAt,
      message: { text: 'what is on today', spans: [{ start: 0, end: 16, source: 'dictated' }] },
    },
    { kind: 'call.handed_off', sequence: 6, thread: 't1', recordedAt },
    {
      kind: 'model.reply',
      sequence: 7,
      thread: 't1',
      recordedAt,
      message: { text: 'Two things.' },
    },
    { kind: 'call.turn_timed', sequence: 8, thread: 't1', recordedAt },
  ] as const;

  expect(collectCaptions(records)).toStrictEqual([
    { sequence: 4, speaker: 'nixie', text: 'Hi there!' },
    { sequence: 5, speaker: 'you', text: 'what is on today' },
  ]);
});

test.each([
  {
    name: 'typed',
    spans: [{ start: 0, end: 15, source: 'typed' }],
  },
  {
    name: 'partly typed',
    spans: [
      { start: 0, end: 8, source: 'dictated' },
      { start: 8, end: 15, source: 'typed' },
    ],
  },
  {
    name: 'with no spans',
    spans: undefined,
  },
] as const)('it leaves out an owner message that was $name', (row) => {
  const recordedAt = new Date('2026-12-08T10:00:00Z');

  const records = [
    {
      kind: 'owner_message',
      sequence: 5,
      thread: 't1',
      recordedAt,
      message: { text: 'add milk please', spans: row.spans },
    },
  ] as const;

  expect(collectCaptions(records)).toStrictEqual([]);
});

test('it leaves out a line whose text was forgotten', () => {
  const recordedAt = new Date('2026-12-08T10:00:00Z');

  const records = [
    { kind: 'call.spoke', sequence: 4, thread: 't1', recordedAt },
    {
      kind: 'owner_message',
      sequence: 5,
      thread: 't1',
      recordedAt,
      message: { text: 'hello?', spans: [{ start: 0, end: 6, source: 'dictated' }] },
    },
  ] as const;

  expect(collectCaptions(records)).toStrictEqual([{ sequence: 5, speaker: 'you', text: 'hello?' }]);
});
