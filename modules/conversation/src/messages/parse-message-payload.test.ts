import { expect, test } from 'bun:test';
import { parseMessagePayload } from './parse-message-payload.ts';

test('it opens a payload with text only as present text', () => {
  expect(parseMessagePayload({ text: 'Soil is dry' }, 'e-1')).toStrictEqual({
    kind: 'present',
    text: 'Soil is dry',
  });
});

test('it opens a payload with a file as present text with the file', () => {
  const file = { file: 'f-1', name: 'beds.csv', bytes: 12, mediaType: 'text/csv' };

  expect(parseMessagePayload({ text: '', file }, 'e-1')).toStrictEqual({
    kind: 'present',
    text: '',
    file,
  });
});

test.each([
  [{ file: { file: 'f-1' } }, 'event e-1 has no text'],
  [
    { text: 'x', file: { file: 'f-1', name: 'a', bytes: '12', mediaType: 'text/csv' } },
    'event e-1 has a bad file reference',
  ],
  [{ text: 'x', file: null }, 'event e-1 has a bad file reference'],
])('it reports the payload %p as damaged', (payload, detail) => {
  expect(parseMessagePayload(payload, 'e-1')).toStrictEqual({ kind: 'damaged', detail });
});

test.each([
  ['puts on one line', 'work\n  PC ', { kind: 'present', text: 'Hi', sessionLabel: 'work PC' }],
  ['leaves out', ' \n ', { kind: 'present', text: 'Hi' }],
] as const)('it %s the device name %p', (_outcome, sessionLabel, expected) => {
  expect(parseMessagePayload({ text: 'Hi', sessionLabel }, 'e-1')).toStrictEqual(expected);
});

test('it keeps which parts were pasted, and drops marks of another shape', () => {
  const pasted = [{ start: 0, end: 2, source: 'pasted' }];

  expect([
    parseMessagePayload({ text: 'Hi', pasted }, 'e-1'),
    parseMessagePayload({ text: 'Hi', pasted: 'all' }, 'e-1'),
  ]).toStrictEqual([
    { kind: 'present', text: 'Hi', pasted: [{ start: 0, end: 2, source: 'pasted' }] },
    { kind: 'present', text: 'Hi' },
  ]);
});
