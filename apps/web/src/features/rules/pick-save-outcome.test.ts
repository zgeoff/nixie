import { expect, test } from 'bun:test';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import type { SaveOutcome } from './pick-save-outcome.ts';
import { pickSaveOutcome } from './pick-save-outcome.ts';

test.each<[string, unknown, SaveOutcome]>([
  ['a save from an older version', { code: 'stale', current: 4 }, { kind: 'stale', current: 4 }],
  ['a save that changes nothing', { code: 'unchanged' }, { kind: 'unchanged' }],
  ['a save of a rule no longer in force', { code: 'missing' }, { kind: 'missing' }],
  [
    'a save of a damaged rule',
    { code: 'damaged', detail: 'the stored body would not open' },
    { kind: 'damaged', detail: 'the stored body would not open' },
  ],
  ['a refusal it does not know', { code: 'wilted' }, { kind: 'failed' }],
])('it reads %s', (_case, refusal, expected) => {
  const error = new ActionFailureError('rules.change', {
    kind: 'refused',
    actionID: 'action-1',
    refusal,
  });

  expect(pickSaveOutcome(error)).toStrictEqual(expected);
});

test('it reads a save a rule denied as failed', () => {
  const error = new ActionFailureError('rules.change', {
    kind: 'denied',
    actionID: 'action-1',
    reason: { text: 'rules change only after a question', credits: [] },
  });

  expect(pickSaveOutcome(error)).toStrictEqual({ kind: 'failed' });
});
