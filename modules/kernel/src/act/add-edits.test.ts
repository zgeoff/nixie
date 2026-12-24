import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import type { ActionID, ActionResult } from '../types.ts';
import { addEdits } from './add-edits.ts';

test('it names each private edit with no value, and cuts a secret out of the others', () => {
  const shown = addEdits(
    { kind: 'done', actionID: toTagged<ActionID>('a-1'), value: null },
    [
      { path: ['text'], label: 'Text', value: 'use violet-key' },
      { path: ['why'], label: 'Why', value: 'a surprise', isPrivate: true },
    ],
    { mayBePrivate: false, scrubText: (text) => text.replace('violet-key', '[cut]') },
  );

  expect(shown).toStrictEqual({
    kind: 'done',
    actionID: toTagged<ActionID>('a-1'),
    value: null,
    edits: [
      { path: ['text'], label: 'Text', value: 'use [cut]' },
      { path: ['why'], label: 'Why', isPrivate: true },
    ],
  });
});

test.each<{ name: string; result: ActionResult; mayBePrivate: boolean }>([
  {
    name: 'a private result',
    result: { kind: 'done', actionID: toTagged<ActionID>('a-1'), value: null, isPrivate: true },
    mayBePrivate: true,
  },
  {
    name: 'a denial of an operation that may be private',
    result: {
      kind: 'denied',
      actionID: toTagged<ActionID>('a-1'),
      reason: { text: 'no', credits: [] },
    },
    mayBePrivate: true,
  },
])('it gives no value of an edit beside $name', (row) => {
  const shown = addEdits(row.result, [{ path: ['text'], label: 'Text', value: 'a surprise' }], {
    mayBePrivate: row.mayBePrivate,
    scrubText: (text) => text,
  });

  expect(shown).toMatchObject({ edits: [{ path: ['text'], label: 'Text', isPrivate: true }] });
  expect(JSON.stringify(shown)).not.toInclude('a surprise');
});

test('it gives the value of an edit beside a public result of an operation that may be private', () => {
  const shown = addEdits(
    { kind: 'done', actionID: toTagged<ActionID>('a-1'), value: null },
    [{ path: ['text'], label: 'Text', value: 'a list' }],
    { mayBePrivate: true, scrubText: (text) => text },
  );

  expect(shown).toMatchObject({ edits: [{ value: 'a list' }] });
});

test('it adds nothing to a result that no approval came before', () => {
  const rejected: ActionResult = {
    kind: 'rejected',
    actionID: toTagged<ActionID>('a-1'),
    byActorID: 'owner',
  };

  const shown = addEdits(rejected, [{ path: ['text'], label: 'Text', value: 'a list' }], {
    mayBePrivate: false,
    scrubText: (text) => text,
  });

  expect(shown).toStrictEqual(rejected);
});
