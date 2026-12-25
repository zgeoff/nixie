import { expect, test } from 'bun:test';
import { collectAnsweredDrafts } from './collect-answered-drafts.ts';

test('it gives what you changed in each field, and says that you changed it when its form has no words', () => {
  const drafts = collectAnsweredDrafts(
    new Map([['beds', 'Tomatoes']]),
    new Map([['note', 'Water early.']]),
    new Map([
      ['when', { kind: 'built', value: { at: 1 }, words: 'once on Fri 9 May 2031' }],
      ['rule', { kind: 'built', value: {} }],
      ['places', { kind: 'invalid', message: 'Name a place.' }],
    ]),
  );

  expect([...drafts]).toStrictEqual([
    ['beds', 'Tomatoes'],
    ['note', 'Water early.'],
    ['when', 'once on Fri 9 May 2031'],
    ['rule', 'As you changed it'],
    ['places', 'As you changed it'],
  ]);
});
