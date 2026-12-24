import { expect, test } from 'bun:test';
import type { ActionID, ActionResult, QuestionID } from '@heynixie/kernel';
import type { SendID } from '@heynixie/kernel/test-utils';
import { toTagged } from '@zgeoff/std';
import { pickConversionResult } from './pick-conversion-result.ts';

test.each<readonly [string, ActionResult, unknown]>([
  [
    'a refusal with a sentence',
    {
      kind: 'refused',
      actionID: toTagged<ActionID>('a1'),
      refusal: { code: 'taken' },
      sentence: 'The name is taken.',
    },
    { kind: 'refused', detail: 'The name is taken.' },
  ],
  [
    'a refusal with no sentence',
    { kind: 'refused', actionID: toTagged<ActionID>('a1'), refusal: { code: 'taken' } },
    { kind: 'refused', detail: '{"code":"taken"}' },
  ],
  [
    'a failure',
    { kind: 'failed', actionID: toTagged<ActionID>('a1'), reason: 'the disk is full' },
    { kind: 'refused', detail: 'the action failed: the disk is full' },
  ],
  [
    'a held send',
    {
      kind: 'sending',
      actionID: toTagged<ActionID>('a1'),
      sendID: toTagged<SendID>('s1'),
    },
    { kind: 'refused', detail: 'the action ended as sending, which a conversion never expects' },
  ],
  [
    'a question',
    {
      kind: 'asked',
      actionID: toTagged<ActionID>('a1'),
      questionID: toTagged<QuestionID>('q1'),
      shortID: 'q7k2a',
    },
    { kind: 'asked', questionShortID: 'q7k2a' },
  ],
])('it reports %s', (_case, result, expected) => {
  const received: unknown = pickConversionResult(result);

  expect(received).toStrictEqual(expected);
});
