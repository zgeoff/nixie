import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseDefinitionWords } from './parse-definition-words.ts';

test('it reads the name, the brief and what a task waits for, and drops a field it does not know', () => {
  const when = { on: 'time.at', match: { at: 5 } };

  expect(
    parseDefinitionWords({ name: 'Weed', brief: 'Weed the beds.', when, stale: true }),
  ).toStrictEqual({ name: 'Weed', brief: 'Weed the beds.', when });
});

test('it refuses a task with no brief, and names the field', () => {
  expect(() => parseDefinitionWords({ name: 'Weed', when: null })).toThrowWithMessage(
    UnreadableEventError,
    'tasks.created has no usable brief',
  );
});
