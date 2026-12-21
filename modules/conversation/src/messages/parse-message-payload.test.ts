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

test('it opens a payload with a file list as present text with the file IDs', () => {
  expect(parseMessagePayload({ text: 'Ripe?', files: ['f-1', 'f-2'] }, 'e-1')).toStrictEqual({
    kind: 'present',
    text: 'Ripe?',
    files: ['f-1', 'f-2'],
  });
});

test.each([
  [{ text: 'x', files: [3] }, 'event e-1 has a bad file list'],
  [{ file: { file: 'f-1' } }, 'event e-1 has no text'],
  [
    { text: 'x', file: { file: 'f-1', name: 'a', bytes: '12', mediaType: 'text/csv' } },
    'event e-1 has a bad file reference',
  ],
  [{ text: 'x', file: null }, 'event e-1 has a bad file reference'],
])('it reports the payload %p as damaged', (payload, detail) => {
  expect(parseMessagePayload(payload, 'e-1')).toStrictEqual({ kind: 'damaged', detail });
});
