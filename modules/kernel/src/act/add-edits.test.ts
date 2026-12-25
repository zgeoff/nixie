import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import type { ActionID, ActionResult } from '../types.ts';
import { addEdits } from './add-edits.ts';

test('it names each edit with its value, and cuts a secret out of each', () => {
  const shown = addEdits(
    { kind: 'done', actionID: toTagged<ActionID>('a-1'), value: null },
    [
      { path: ['text'], label: 'Text', value: 'use violet-key' },
      { path: ['tags'], label: 'Tags', value: ['roses', 'violet-key'] },
    ],
    (text) => text.replace('violet-key', '[cut]'),
  );

  expect(shown).toStrictEqual({
    kind: 'done',
    actionID: toTagged<ActionID>('a-1'),
    value: null,
    edits: [
      { path: ['text'], label: 'Text', value: 'use [cut]' },
      { path: ['tags'], label: 'Tags', value: ['roses', '[cut]'] },
    ],
  });
});

test('it gives the value of an edit beside a denial', () => {
  const denied: ActionResult = {
    kind: 'denied',
    actionID: toTagged<ActionID>('a-1'),
    reason: { text: 'no', credits: [] },
  };

  const edits = [{ path: ['text'], label: 'Text', value: 'a list' }];
  const shown = addEdits(denied, edits, (text) => text);

  expect(shown).toStrictEqual({ ...denied, edits });
});

test('it adds nothing to a result that no approval came before', () => {
  const rejected: ActionResult = {
    kind: 'rejected',
    actionID: toTagged<ActionID>('a-1'),
    byActorID: 'owner',
  };

  const shown = addEdits(
    rejected,
    [{ path: ['text'], label: 'Text', value: 'a list' }],
    (text) => text,
  );

  expect(shown).toStrictEqual(rejected);
});
