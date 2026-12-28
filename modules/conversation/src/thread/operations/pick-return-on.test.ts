import { expect, test } from 'bun:test';
import { pickReturnOn } from './pick-return-on.ts';
import type { ReturnOn } from './pick-return-on.ts';

test.each<[string, Parameters<typeof pickReturnOn>[0], boolean, ReturnOn | null]>([
  ['wakes the agent that asked, unless it says otherwise', {}, true, 'wake'],
  ['keeps the choice the agent made', { returnOn: 'next-turn' }, true, 'next-turn'],
  ['returns nothing of a private report', { report: { threadID: 'conversation' } }, true, 'none'],
  [
    'takes none beside a report',
    { report: { threadID: 'conversation' }, returnOn: 'none' },
    true,
    'none',
  ],
  [
    'refuses a wake beside a report',
    { report: { threadID: 'conversation' }, returnOn: 'wake' },
    true,
    null,
  ],
  ['returns your own thread to nobody', {}, false, 'none'],
  ['refuses a return for your own thread', { returnOn: 'next-turn' }, false, null],
])('it %s', (_name, asked, isAgent, expected) => {
  expect(pickReturnOn(asked, isAgent)).toBe(expected);
});
