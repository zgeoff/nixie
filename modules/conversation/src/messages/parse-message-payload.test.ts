import { expect, test } from 'bun:test';
import { parseMessagePayload } from './parse-message-payload.ts';

test('it opens a payload with text only as present text', () => {
  expect(parseMessagePayload({ text: 'Soil is dry' }, 'e-1')).toStrictEqual({
    kind: 'present',
    text: 'Soil is dry',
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
  [{ text: 'x', files: 'f-1' }, 'event e-1 has a bad file list'],
  [{ files: ['f-1'] }, 'event e-1 has no text'],
])('it reports the payload %p as damaged', (payload, detail) => {
  expect(parseMessagePayload(payload, 'e-1')).toStrictEqual({ kind: 'damaged', detail });
});
