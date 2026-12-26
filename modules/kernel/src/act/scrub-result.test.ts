import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import type { ActionID } from '../types.ts';
import { scrubOutcome, scrubResult } from './scrub-result.ts';
import type { SettledResult } from './write-settled.ts';

test.each<[string, SettledResult, SettledResult]>([
  [
    'a refusal and its sentence',
    {
      kind: 'refused',
      actionID: toTagged<ActionID>('a-1'),
      refusal: { code: 'busy', detail: 'bed turnip-7 is full' },
      sentence: 'Bed turnip-7 is full.',
    },
    {
      kind: 'refused',
      actionID: toTagged<ActionID>('a-1'),
      refusal: { code: 'busy', detail: 'bed [cut] is full' },
      sentence: 'Bed [cut] is full.',
    },
  ],
  [
    'the reason of a failure',
    { kind: 'failed', actionID: toTagged<ActionID>('a-1'), reason: 'turnip-7 broke' },
    { kind: 'failed', actionID: toTagged<ActionID>('a-1'), reason: '[cut] broke' },
  ],
  [
    'what a send returned',
    {
      kind: 'sent',
      actionID: toTagged<ActionID>('a-1'),
      outcome: { kind: 'done', sent: { reply: 'got turnip-7' }, confirmedBy: null },
      sources: [],
    },
    {
      kind: 'sent',
      actionID: toTagged<ActionID>('a-1'),
      outcome: { kind: 'done', sent: { reply: 'got [cut]' }, confirmedBy: null },
      sources: [],
    },
  ],
])('it cuts a secret from %s', (_name, result, cut) => {
  expect(scrubResult(result, (text) => text.replaceAll('turnip-7', '[cut]'))).toStrictEqual(cut);
});

test('it cuts a secret from the reason a send failed', () => {
  const outcome = scrubOutcome({ kind: 'failed', reason: 'refused turnip-7' }, (text) =>
    text.replaceAll('turnip-7', '[cut]'),
  );

  expect(outcome).toStrictEqual({ kind: 'failed', reason: 'refused [cut]' });
});
