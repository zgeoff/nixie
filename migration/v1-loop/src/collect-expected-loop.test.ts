import { expect, test } from 'bun:test';
import { collectExpectedLoop } from './collect-expected-loop.ts';

test.each([
  {
    title: 'nothing for a thread with no message or summary',
    rows: [],
    expected: { summary: null, last: null },
  },
  {
    title: 'the newest message alone when v1 kept no summary',
    rows: [
      { sequence: 1, recordedAtMs: 100, kind: 'owner_message', payload: '{}' },
      { sequence: 2, recordedAtMs: 200, kind: 'model.reply', payload: '{}' },
      { sequence: 3, recordedAtMs: 300, kind: 'model.request_ended', payload: '{}' },
    ],
    expected: { summary: null, last: { sequence: 2, atMs: 200 } },
  },
  {
    title: 'the newest summary with the newest message it covers',
    rows: [
      { sequence: 1, recordedAtMs: 100, kind: 'owner_message', payload: '{}' },
      {
        sequence: 2,
        recordedAtMs: 200,
        kind: 'model.session_summarized',
        payload: '{"throughSequence":1}',
      },
      { sequence: 3, recordedAtMs: 300, kind: 'task_message', payload: '{"kind":"message"}' },
      { sequence: 4, recordedAtMs: 400, kind: 'owner_message', payload: '{}' },
      {
        sequence: 5,
        recordedAtMs: 500,
        kind: 'model.session_summarized',
        payload: '{"throughSequence":3}',
      },
    ],
    expected: {
      summary: { sequence: 5, atMs: 500, through: { sequence: 3, atMs: 300 } },
      last: { sequence: 4, atMs: 400 },
    },
  },
  {
    title: 'a summary that covers no message',
    rows: [
      {
        sequence: 1,
        recordedAtMs: 100,
        kind: 'model.session_summarized',
        payload: '{"throughSequence":0}',
      },
      { sequence: 2, recordedAtMs: 200, kind: 'owner_message', payload: '{}' },
    ],
    expected: {
      summary: { sequence: 1, atMs: 100, through: null },
      last: { sequence: 2, atMs: 200 },
    },
  },
  {
    title: 'no reply that a void took back as a message',
    rows: [
      { sequence: 1, recordedAtMs: 100, kind: 'owner_message', payload: '{}' },
      { sequence: 2, recordedAtMs: 200, kind: 'model.reply', payload: '{}' },
      {
        sequence: 3,
        recordedAtMs: 300,
        kind: 'model.reply_voided',
        payload: '{"replySequence":2}',
      },
    ],
    expected: { summary: null, last: { sequence: 1, atMs: 100 } },
  },
])('it expects $title', (row) => {
  expect(collectExpectedLoop(row.rows)).toStrictEqual(row.expected);
});

test('it refuses a summary that names no throughSequence', () => {
  expect(() =>
    collectExpectedLoop([
      { sequence: 7, recordedAtMs: 700, kind: 'model.session_summarized', payload: '{}' },
    ]),
  ).toThrowWithMessage(
    TypeError,
    /^v1 record 7 \(model\.session_summarized\) names no throughSequence$/u,
  );
});
