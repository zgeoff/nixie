import { expect, test } from 'bun:test';
import { toSubjectNoun } from './to-subject-noun.ts';

test.each([
  { type: 'garden.bed', noun: 'bed' },
  { type: 'garden.seed-tray', noun: 'seed tray' },
])('it calls a subject of the type $type a $noun', (row) => {
  expect(toSubjectNoun(row.type)).toBe(row.noun);
});
