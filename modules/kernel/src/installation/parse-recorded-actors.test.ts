import { expect, test } from 'bun:test';
import { parseRecordedActors } from './parse-recorded-actors.ts';

test('it reads each recorded role with its ID', () => {
  expect(parseRecordedActors('[{"role":"owner","id":"actor-owner-1"}]')).toStrictEqual([
    { role: 'owner', id: 'actor-owner-1' },
  ]);
});

test.each([
  ['text that is not JSON', '[{"role":'],
  ['JSON that is not a list', '{"role":"owner","id":"actor-owner-1"}'],
  ['an actor with no ID', '[{"role":"owner"}]'],
])('it returns null for %s', (_name, text) => {
  expect(parseRecordedActors(text)).toBeNull();
});
