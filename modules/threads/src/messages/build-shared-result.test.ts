import { expect, test } from 'bun:test';
import type { ActionID, ActionResult } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { buildSharedResult } from './build-shared-result.ts';

test.each<{ name: string; result: ActionResult; shared: ActionResult }>([
  {
    name: 'what a private result returned',
    result: {
      kind: 'done',
      actionID: toTagged<ActionID>('action-1'),
      value: 'peas',
      isPrivate: true,
      edits: [{ path: ['text'], label: 'Text', isPrivate: true }],
    },
    shared: {
      kind: 'done',
      actionID: toTagged<ActionID>('action-1'),
      value: null,
      isPrivate: true,
      edits: [{ path: ['text'], label: 'Text', isPrivate: true }],
    },
  },
  {
    name: 'why a private action was refused',
    result: {
      kind: 'refused',
      actionID: toTagged<ActionID>('action-1'),
      refusal: { code: 'no-peas' },
      sentence: 'There are no peas.',
      isPrivate: true,
      edits: [{ path: ['text'], label: 'Text', isPrivate: true }],
    },
    shared: {
      kind: 'refused',
      actionID: toTagged<ActionID>('action-1'),
      refusal: null,
      isPrivate: true,
      edits: [{ path: ['text'], label: 'Text', isPrivate: true }],
    },
  },
  {
    name: 'why a private action failed',
    result: {
      kind: 'failed',
      actionID: toTagged<ActionID>('action-1'),
      reason: 'no room for peas',
      isPrivate: true,
      edits: [{ path: ['text'], label: 'Text', isPrivate: true }],
    },
    shared: {
      kind: 'failed',
      actionID: toTagged<ActionID>('action-1'),
      reason: 'The reason is private.',
      isPrivate: true,
      edits: [{ path: ['text'], label: 'Text', isPrivate: true }],
    },
  },
])('it leaves out $name, and keeps what the user changed', (row) => {
  expect(buildSharedResult(row.result)).toStrictEqual(row.shared);
});

test('it keeps a public result whole', () => {
  const result: ActionResult = {
    kind: 'done',
    actionID: toTagged<ActionID>('action-1'),
    value: 'peas',
  };

  expect(buildSharedResult(result)).toStrictEqual(result);
});
