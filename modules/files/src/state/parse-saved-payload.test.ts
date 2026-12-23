import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseSavedPayload } from './parse-saved-payload.ts';

test.each([
  { name: 'seeds.csv', key: 'c2VlZA==', durationMs: null },
  { name: 'robin.wav', key: 'c2VlZA==', durationMs: 1200 },
])('it reads %o', (payload) => {
  expect(parseSavedPayload(payload)).toStrictEqual(payload);
});

test('it drops a field it does not know', () => {
  const payload = { name: 'seeds.csv', key: 'c2VlZA==', durationMs: null };

  expect(parseSavedPayload({ ...payload, stale: true })).toStrictEqual(payload);
});

test.each([
  [{ key: 'c2VlZA==', durationMs: null }, 'name'],
  [{ name: 'seeds.csv', key: 'not a key', durationMs: null }, 'key'],
  [{ name: 'seeds.csv', key: 'c2VlZA==' }, 'durationMs'],
  [{ name: 'seeds.csv', key: 'c2VlZA==', durationMs: 'long' }, 'durationMs'],
])('it refuses %o, and names the kind and the field', (stored, field) => {
  expect(() => parseSavedPayload(stored)).toThrowWithMessage(
    UnreadableEventError,
    `files.saved has no usable ${field}`,
  );
});
