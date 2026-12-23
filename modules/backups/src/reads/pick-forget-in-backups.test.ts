import { expect, test } from 'bun:test';
import { pickForgetInBackups } from './pick-forget-in-backups.ts';
import type { ForgetFacts, ForgetInBackups } from './pick-forget-in-backups.ts';

test.each<[string, ForgetFacts, ForgetInBackups]>([
  [
    'unknown while the folder is not read',
    { isLookGood: false, hasForgotten: false, isPublished: true, newest: null },
    'unknown',
  ],
  [
    'complete when nothing was forgotten',
    { isLookGood: true, hasForgotten: false, isPublished: false, newest: null },
    'complete',
  ],
  [
    'pending before a set covers it',
    { isLookGood: true, hasForgotten: true, isPublished: false, newest: null },
    'pending',
  ],
  [
    'pending while the set that covers it waits',
    { isLookGood: true, hasForgotten: true, isPublished: false, newest: { state: 'staged' } },
    'pending',
  ],
  [
    'failed when the newest set that covers it failed',
    { isLookGood: true, hasForgotten: true, isPublished: false, newest: { state: 'failed' } },
    'failed',
  ],
  [
    'complete once a set that covers it published, though a later one failed',
    { isLookGood: true, hasForgotten: true, isPublished: true, newest: { state: 'failed' } },
    'complete',
  ],
])('it reads a forget as %s', (_name, facts, expected) => {
  expect(pickForgetInBackups(facts)).toBe(expected);
});
